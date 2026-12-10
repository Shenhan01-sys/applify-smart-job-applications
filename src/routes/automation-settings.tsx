/**
 * src/routes/automation-settings.tsx : halaman PENGATURAN AGEN (URL: /automation-settings).
 *
 * PERAN FILE
 * Di sini pengguna mengisi data dan preferensi yang dipakai agen Applify saat mencari lowongan dan mengisi
 * formulir lamaran: data pribadi (nama, telepon, kota, alamat), jawaban tetap formulir (pengalaman, visa, gaji,
 * masa pemberitahuan, LinkedIn, surat lamaran bawaan), preferensi pencarian (kata kunci, lokasi, daftar hindar),
 * perilaku agen (berhenti bila ada pertanyaan yang tak bisa dijawab), dan tampilan model AI menurut paket.
 * Halaman terbagi menjadi LIMA TAB. Semua isian tersimpan SEKALI lewat tombol "Simpan Pengaturan" (kecuali tab
 * Model AI yang hanya menampilkan informasi).
 *
 * ROUTING BERBASIS FILE
 * Nama file `automation-settings.tsx` menjadi URL `/automation-settings` (daftar rute dibuat otomatis oleh plugin
 * TanStackRouterVite ke src/routeTree.gen.ts, bukan routes/web.php manual). Rute ini dijaga `beforeLoad`: tanpa sesi
 * login, pengguna dialihkan ke /login dengan parameter `redirect` supaya setelah login kembali ke sini.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil dari (tautan ke "/automation-settings"):
 *   - menu samping "Pengaturan Agen" (src/lib/navItems.ts, digambar src/components/app/AppShell.tsx),
 *   - src/routes/dashboard.tsx (pintasan), src/routes/applications.tsx (tautan "Pengaturan Agen"),
 *   - src/components/ApprovalReviewModal.tsx (dari layar /approvals, membawa `?dari=persetujuan`),
 *   - src/components/AutomationStatusCard.tsx dan src/components/AIJobScanner.tsx (tautan pengaturan lokasi).
 * Memanggil:
 *   - src/services/automationApi.ts `getSettings` dan `updateSettings`: GET dan PUT /api/automation/settings di
 *     backend Fastify (backend/api/routes/automation.ts). Backend hanya menerima kolom daftar putih
 *     (backend/services/automation-settings.ts) dan menulis ke tabel Postgres `user_automation_settings`
 *     (satu baris per pengguna) dengan kunci service-role.
 *   - Supabase langsung (`supabase.from("profiles")` dan `supabase.from("subscriptions")`) untuk membaca profil dan paket.
 *   - Fungsi murni pembantu di src/lib: settingsForm.ts, settingsProfileFallback.ts, visaChoice.ts, returnTo.ts,
 *     searchLocation.ts, planInfo.ts, authRedirect.ts, apiErrors.ts.
 * Pembaca data ini sesudahnya: worker (pengisi formulir Playwright), ekstensi Chrome, dan backend, saat mengisi
 * formulir lamaran dan membuat kartu persetujuan di /approvals.
 *
 * ANALOGI LARAVEL/MYSQL
 * Setara halaman "Settings" dengan SettingsController@edit dan @update, form request, dan satu baris per pengguna di
 * tabel `user_automation_settings` (relasi hasOne dari users). Bedanya, form ini dirender di browser (React), lalu
 * mengirim JSON lewat PUT ke API, bukan POST form biasa ke controller Blade.
 *
 * DAFTAR ISI
 *   - isMockMode          : pembantu "mode demo" (VITE_MOCK_MODE) agar halaman jalan tanpa server.
 *   - Route               : definisi rute, penjaga login, dan penyaring `?dari=`.
 *   - tabs                : daftar lima tab (id, label, ikon).
 *   - AutomationSettingsPage : komponen halaman (state, handleTabChange, loadSettings, handleSave, updateField, tampilan).
 *   - InputField          : kolom teks berlabel (dipakai hampir semua isian).
 *   - CommaListField      : kolom daftar dipisah koma (kata kunci, daftar hindar).
 *   - SelectField         : kolom pilihan (sponsor visa).
 *   - ToggleField         : saklar hidup/mati.
 *   - AITierDisplay       : isi tab Model AI (membaca paket lalu menampilkan urutan model).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Di mana pengaturan ini disimpan, dan bagaimana mencegah pengguna lain menimpanya?
 *   J: Di tabel `user_automation_settings` (satu baris per pengguna). Browser tidak menulis tabel langsung. Ia memanggil
 *      PUT /api/automation/settings di backend dengan token login (JWT) di header. Backend mengambil `user_id` dari
 *      token (bukan dari badan permintaan), lalu hanya menulis kolom yang masuk daftar putih.
 *   T: Kenapa gaji disimpan sebagai teks di state lalu diubah ke angka saat Simpan?
 *   J: Pengguna mengetik bentuk bebas ("5.000.000", "6,5 jt"). Kolom harus tetap bisa diketik setengah jalan, jadi
 *      teks mentah disimpan di `salaryText`. Saat Simpan, `parseIndonesianSalary` mengubahnya jadi angka atau
 *      menolak dengan pesan galat. Kolom kosong disimpan sebagai null, bukan 0.
 *   T: Mengapa saat gagal memuat, halaman menampilkan galat dan bukan data contoh?
 *   J: Komentar di kode: bila data contoh ditampilkan, pengguna bisa menyimpannya dan menimpa pengaturan aslinya.
 *      Karena itu `loadError` menampilkan `ErrorState` dengan tombol "Coba lagi".
 *   T: Mengapa tidak ada saklar "minta persetujuan sebelum kirim"?
 *   J: Worker selalu meminta persetujuan sebelum mengirim lamaran (komentar di tab Perilaku Agen). Saklar yang bisa
 *      dimatikan akan menyesatkan, jadi diganti catatan teks. Ini inti human-in-the-loop Applify.
 *   T: Apa yang terjadi bila `key={tabKey}` dihapus?
 *   J: Konten tab tidak dipasang ulang saat berganti tab, sehingga animasi geser tidak diputar ulang. Fungsi
 *      halaman tetap benar; hanya efek animasinya yang hilang.
 */

// createFileRoute = pembuat rute berbasis file. Link = tautan internal tanpa muat ulang halaman. redirect = fungsi
// untuk mengalihkan halaman; di `beforeLoad` ia di-`throw` (dilempar) supaya router berpindah, mirip `return redirect()`
// di controller atau middleware Laravel.
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
// Hook React. useState = variabel yang bila berubah membuat layar digambar ulang. useEffect = kode yang jalan setelah
// layar tergambar dan saat dependensinya berubah. useId = menghasilkan id unik stabil (untuk menghubungkan <label> dan
// kolom isiannya).
import { useState, useEffect, useId } from "react";
// Klien Supabase tunggal (src/lib/supabase.ts): dipakai untuk membaca sesi login, tabel profiles, dan tabel subscriptions.
import { supabase } from "@/lib/supabase";
// Kerangka halaman (sidebar, header, tab ponsel) yang dipakai semua halaman sesudah login (src/components/app/AppShell.tsx).
// Mirip layout Blade `@extends('layouts.app')`; isi halaman dibungkus <AppShell>...</AppShell>.
import AppShell from "@/components/app/AppShell";
// Service API ke backend Fastify (src/services/automationApi.ts): `automationApi.getSettings()` dan `updateSettings()`.
// `AutomationSettings` = tipe (interface) bentuk objek pengaturan; kolomnya sama dengan tabel user_automation_settings.
import { automationApi, AutomationSettings } from "@/services/automationApi";
// Data contoh untuk mode demo (VITE_MOCK_MODE=true): dipakai agar halaman bisa dijalankan tanpa backend atau login.
import { mockAutomationSettings, mockSubscription } from "@/mocks/mockData";
// PLAN_MODELS = daftar model AI per paket ("free" atau "pro") untuk tab Model AI (src/lib/planInfo.ts).
import { PLAN_MODELS } from "@/lib/planInfo";
// lucide-react = pustaka ikon SVG berbentuk komponen React. Catatan: Briefcase, ToggleLeft, ChevronRight, dan Crown
// diimpor tetapi tidak dipakai di file ini (dari pencarian nama di file).
import { 
  // Ikon: Loader2 (spinner), Save (simpan), User, FileText, Search, Settings, Brain.
  Loader2, Save, User, FileText, Search, Settings, Brain,
  // Ikon: Briefcase, MapPin, DollarSign, Clock, CheckCircle2, ToggleLeft (beberapa tidak dipakai).
  Briefcase, MapPin, DollarSign, Clock, CheckCircle2, ToggleLeft,
  // Ikon: AlertCircle, Sparkles, ChevronRight, Crown, Zap, Lock, BarChart3.
  AlertCircle, Sparkles, ChevronRight, Crown, Zap, Lock, BarChart3
// Semua ikon di atas dari pustaka lucide-react.
} from "lucide-react";
// sonner = pustaka toast (notifikasi kecil di pojok layar). `toast.error(...)` menampilkan pesan merah; wadahnya
// (<Toaster />) dipasang sekali di src/routes/__root.tsx.
import { toast } from "sonner";
// Menerjemahkan galat panggilan API (401, 429, 503, jaringan, dst.) menjadi pesan Indonesia (src/lib/apiErrors.ts).
import { describeApiError } from "@/lib/apiErrors";
// Kotak galat standar dengan tombol "Coba lagi" (src/components/ErrorState.tsx).
import { ErrorState } from "@/components/ErrorState";
// Pilihan sponsor visa: VISA_OPTIONS (Belum dipilih, Tidak, Ya), visaSelectValue (nilai tersimpan -> nilai tampil),
// visaValueToStore (nilai pilihan -> nilai disimpan). Dijelaskan di src/lib/visaChoice.ts.
import { VISA_OPTIONS, visaSelectValue, visaValueToStore } from "@/lib/visaChoice";
// Fungsi murni pengolah isian (src/lib/settingsForm.ts): listToText/parseCommaList/sameList untuk daftar dipisah koma;
// parseIndonesianSalary untuk gaji ("6,5 jt" -> 6500000); numberToText untuk angka -> isi kolom;
// parseNoticePeriod/noticePeriodToText untuk masa pemberitahuan (0 sah).
import { listToText, noticePeriodToText, numberToText, parseCommaList, parseIndonesianSalary, parseNoticePeriod, sameList } from "@/lib/settingsForm";
// Melengkapi kolom identitas yang kosong (nama, telepon, kota, LinkedIn, situs) dari baris Profil (src/lib/settingsProfileFallback.ts).
import { mergeIdentityFromProfile } from "@/lib/settingsProfileFallback";
// Membuat parameter `redirect` untuk /login dari lokasi saat ini, agar setelah login pengguna kembali ke halaman ini
// (src/lib/authRedirect.ts).
import { loginSearchWithRedirect } from "@/lib/authRedirect";
// Teks placeholder dan petunjuk kolom "Lokasi pencarian" (src/lib/searchLocation.ts).
import { SETTINGS_LOCATION_HINT, SETTINGS_LOCATION_PLACEHOLDER } from "@/lib/searchLocation";
// validateReturnSearch = menyaring parameter `?dari=` agar hanya kunci yang diizinkan ("persetujuan") yang lolos
// (src/lib/returnTo.ts); mencegah open redirect.
import { validateReturnSearch } from "@/lib/returnTo";
// Tautan "Kembali ke Persetujuan" yang hanya tampil bila halaman dibuka dengan `?dari=persetujuan`
// (src/components/ReturnLink.tsx).
import { ReturnLink } from "@/components/ReturnLink";

/**
 * isMockMode : benar bila variabel env `VITE_MOCK_MODE` bernilai persis "true" (mode demo).
 *
 * `import.meta.env` = cara Vite membaca variabel env saat build; hanya yang berawalan VITE_ yang sampai ke browser.
 * Dalam mode demo, halaman tidak memanggil server dan tidak mengharuskan login (data contoh dari mocks/mockData).
 * Catatan: fungsi dengan nama yang sama juga ada di src/lib/appConfig.ts; di file ini didefinisikan ulang secara lokal.
 * Kalau diubah: mengubah pembandingan menjadi `!== "false"` membuat mode demo menyala bila env kosong, sehingga data
 * contoh bisa tampil di produksi.
 */
const isMockMode = () => import.meta.env.VITE_MOCK_MODE === "true";

/**
 * Route : definisi rute `/automation-settings`.
 *
 * Opsi yang dipakai:
 *   - beforeLoad     : penjaga login yang jalan SEBELUM halaman tampil (mirip middleware `auth` di Laravel).
 *   - head           : judul tab "Pengaturan Agen". Catatan: tidak ditemukan `<HeadContent />` atau `document.title` di src yang
 *                      membaca opsi ini, jadi kemungkinan belum berpengaruh pada judul tab (dugaan dari pencarian kode).
 *   - validateSearch : menyaring query string `?dari=persetujuan` lewat `validateReturnSearch`. Hasilnya dibaca
 *                      komponen dengan `Route.useSearch()`.
 *   - component      : komponen halaman `AutomationSettingsPage`.
 *
 * Kalau diubah: menghapus `beforeLoad` membuat halaman bisa dibuka tanpa login (data tidak akan termuat karena API
 * menolak tanpa token, tetapi layar tetap muncul). String "/automation-settings" harus sama dengan nama file.
 */
// Mendaftarkan rute /automation-settings (pembuat rute lalu objek opsi).
export const Route = createFileRoute("/automation-settings")({
  // `beforeLoad` menerima konteks rute; `{ location }` (destructuring) mengambil alamat halaman saat ini. Fungsinya
  // `async` karena menunggu pembacaan sesi.
  beforeLoad: async ({ location }) => {
    // Mode demo: lewati pemeriksaan login.
    if (isMockMode()) return;
    // Destructuring bersarang: hasil `getSession()` berbentuk `{ data: { session } }`; yang diambil hanya `session`
    // (null bila belum login). Pembacaan ini dari localStorage browser, bukan permintaan jaringan baru.
    const { data: { session } } = await supabase.auth.getSession();
    // Tidak ada sesi: lempar redirect ke /login. `loginSearchWithRedirect(location)` menaruh alamat halaman ini di
    // parameter `redirect`, sehingga setelah login pengguna dikembalikan ke sini.
    if (!session) throw redirect({ to: "/login", search: loginSearchWithRedirect(location) });
  },
  // Judul tab browser untuk halaman pengaturan agen.
  head: () => ({ meta: [{ title: "Pengaturan Agen — Applify" }] }),
  // `validateSearch` memakai fungsi `validateReturnSearch` langsung (bukan fungsi bungkus): router memanggilnya dengan
  // objek query mentah, hasilnya `{ dari?: "persetujuan" }`. Komentar asli di bawah menyebut permintaan REQ-051.
  // REQ-051: ?dari=persetujuan menampilkan tautan kembali ke Persetujuan (lib/returnTo.ts).
  validateSearch: validateReturnSearch,
  // Komponen yang digambar untuk rute ini.
  component: AutomationSettingsPage,
});

/**
 * tabs : daftar lima tab halaman, berurutan dari kiri ke kanan. Tiap anggota `{ id, label, icon }`.
 *
 * `id` = kunci yang dicocokkan dengan state `activeTab`; `label` = teks tombol; `icon` = KOMPONEN ikon (bukan elemen),
 * jadi nanti ditulis `const Icon = tab.icon; <Icon />`. Urutan array juga dipakai `handleTabChange` untuk menentukan
 * arah animasi geser (maju atau mundur).
 * Kalau diubah: menambah satu tab di sini juga menuntut blok `{activeTab === '...' && (...)}` baru di tampilan; id yang
 * tidak punya blok tampilan akan menghasilkan konten kosong.
 */
const tabs = [
  // Tab Data Pribadi.
  { id: 'personal', label: 'Data Pribadi', icon: User },
  // Tab Jawaban Lamaran.
  { id: 'answers', label: 'Jawaban Lamaran', icon: FileText },
  // Tab Pencarian.
  { id: 'search', label: 'Pencarian', icon: Search },
  // Tab Perilaku Agen.
  { id: 'behavior', label: 'Perilaku Agen', icon: Settings },
  // Tab Model AI.
  { id: 'ai', label: 'Model AI', icon: Brain },
];

/**
 * AutomationSettingsPage : komponen halaman pengaturan agen.
 *
 * Props: tidak ada (komponen halaman rute). Data datang dari `Route.useSearch()` dan dari API.
 * Nilai kembali: JSX. Ada tiga keluaran bergantung state:
 *   1. `loading` benar          : pemuat "Memuat pengaturan agen...".
 *   2. `loadError` terisi       : kotak galat dengan tombol "Coba lagi" (memanggil `loadSettings` lagi).
 *   3. selain itu               : header, tombol tab, isi tab aktif, dan tombol Simpan.
 *
 * Alur data: `loadSettings` mengisi `settings` saat halaman dibuka; setiap ketikan memanggil `updateField` (mengubah
 * state saja, belum ke server); `handleSave` mengirim seluruh objek `settings` ke server.
 *
 * Efek samping: panggilan jaringan (API dan Supabase), `toast.error`, pewaktu 2 detik untuk pesan "tersimpan".
 * Kalau diubah: urutan dan isi `tabs` menentukan tampilan; mengganti `handleSave` mengubah apa yang dikirim ke backend.
 */
function AutomationSettingsPage() {
  // `Route.useSearch()` = hook yang mengembalikan query string yang SUDAH disaring `validateSearch`
  // (bentuknya `{ dari?: "persetujuan" }`). Diteruskan ke <ReturnLink> yang memutuskan tampil atau tidak.
  const returnSearch = Route.useSearch();
  // Penjelasan umum state (useState): `const [nilai, setNilai] = useState(awal)`. `setNilai(x)` mengganti nilai dan
  // menggambar ulang komponen. Daftar state halaman ini:
  //   savedOnce          : benar sesudah Simpan sukses (memunculkan tautan kembali di samping tombol Simpan).
  //   settings           : objek pengaturan yang sedang diedit; tipe generic `<AutomationSettings>`, awalnya `{}`.
  //   salaryText         : teks mentah dua kolom gaji (diurai saat Simpan).
  //   salaryErrors       : pesan galat per kolom gaji; `Record<string, string>` = objek kunci string ke nilai string.
  //   activeTab          : id tab yang sedang terbuka.
  //   loading / saving   : sedang memuat / sedang menyimpan.
  //   loadError          : pesan galat bila memuat gagal ("" = tidak ada galat).
  //   profileSyncedCount : berapa kolom identitas yang diisi otomatis dari profil (untuk catatan di tab Data Pribadi).
  //   showSaved          : tampilkan toast hijau "Pengaturan disimpan!" sementara.
  //   tabKey / direction : pemicu dan arah animasi geser saat tab berganti.
  // REQ-051: sesudah tersimpan, tautan kembali juga muncul di samping tombol Simpan.
  // savedOnce: true sesudah Simpan sukses (memunculkan tautan kembali).
  const [savedOnce, setSavedOnce] = useState(false);
  // settings: objek pengaturan yang sedang diedit; awalnya kosong.
  const [settings, setSettings] = useState<AutomationSettings>({});
  // salaryText: teks mentah dua kolom gaji.
  const [salaryText, setSalaryText] = useState({ desired_salary: "", current_ctc: "" });
  // salaryErrors: pesan galat per kolom gaji.
  const [salaryErrors, setSalaryErrors] = useState<Record<string, string>>({});
  // activeTab: id tab yang terbuka.
  const [activeTab, setActiveTab] = useState('personal');
  // loading: true selama pengaturan dimuat.
  const [loading, setLoading] = useState(true);
  // saving: true selama proses simpan.
  const [saving, setSaving] = useState(false);
  // loadError: pesan galat pemuatan (string kosong = tidak ada).
  const [loadError, setLoadError] = useState("");
  // profileSyncedCount: jumlah kolom identitas yang diisi otomatis dari profil.
  const [profileSyncedCount, setProfileSyncedCount] = useState(0);
  // showSaved: true sementara untuk toast "Pengaturan disimpan!".
  const [showSaved, setShowSaved] = useState(false);
  // tabKey: naik tiap ganti tab agar animasi diputar ulang.
  const [tabKey, setTabKey] = useState(0);
  // direction: arah animasi geser.
  const [direction, setDirection] = useState<'next' | 'prev'>('next');

  /**
   * handleTabChange : berpindah tab dan menyiapkan animasi geser.
   *
   * Parameter: `tabId` = id tab tujuan. Nilai kembali: tidak ada.
   * Langkah kerja:
   *   1. Cari posisi tab sekarang dan tab tujuan di array `tabs` (`findIndex`).
   *   2. Bila tujuan lebih ke kanan, arah "next" (geser dari kanan); bila ke kiri, "prev".
   *   3. Ganti `activeTab`, lalu naikkan `tabKey` sebesar 1.
   * `setTabKey(k => k + 1)` = bentuk fungsi ("ubah berdasarkan nilai sebelumnya"). `tabKey` dipakai sebagai atribut
   * `key` pada pembungkus isi tab; saat key berubah, React membongkar dan memasang ulang elemen itu sehingga
   * animasi CSS diputar ulang.
   * Kalau diubah: bila `setTabKey` dihapus, animasi hanya berjalan sekali.
   */
  // handleTabChange: dipanggil tombol tab dengan id tab tujuan.
  const handleTabChange = (tabId: string) => {
    // currentIndex: posisi tab aktif.
    const currentIndex = tabs.findIndex(t => t.id === activeTab);
    // newIndex: posisi tab tujuan.
    const newIndex = tabs.findIndex(t => t.id === tabId);
    // Arah animasi: maju bila tab tujuan lebih ke kanan.
    setDirection(newIndex > currentIndex ? 'next' : 'prev');
    // Ganti tab aktif.
    setActiveTab(tabId);
    // Naikkan tabKey agar animasi diputar ulang.
    setTabKey(k => k + 1);
  };

  // useEffect(fungsi, [] ): array dependensi kosong = jalankan SEKALI setelah halaman pertama tergambar. Di sinilah
  // data dimuat. Kalau `[]` diganti dengan variabel (misalnya `[activeTab]`), data akan dimuat ulang setiap ganti tab
  // dan isian yang belum disimpan tertimpa.
  useEffect(() => {
    // Muat pengaturan sekali (loadSettings didefinisikan di bawah).
    loadSettings();
  // Dependensi [] = muat pengaturan sekali saat halaman dibuka, seperti query di controller edit(). Kalau array dihapus, pengaturan dimuat ulang tiap render dan isian yang sedang diketik tertimpa.
  }, []);

  /**
   * loadSettings : memuat pengaturan pengguna dari server (dan melengkapinya dari profil).
   *
   * Parameter: tidak ada. Nilai kembali: Promise<void>. Juga dipakai sebagai `onRetry` tombol "Coba lagi".
   * Langkah kerja:
   *   1. Nyalakan `loading`, kosongkan `loadError`.
   *   2. Mode demo: isi dari data contoh lalu keluar (blok `finally` tetap mematikan `loading`).
   *   3. `automationApi.getSettings()`: GET /api/automation/settings, padanan SQL
   *      `SELECT * FROM user_automation_settings WHERE user_id = :pengguna LIMIT 1`.
   *   4. Baca baris profil pengguna dari Supabase (nama lengkap, telepon, lokasi, LinkedIn, portofolio). Bila gagal,
   *      lanjutkan tanpa profil (galat ini sengaja ditelan).
   *   5. `mergeIdentityFromProfile`: kolom identitas yang KOSONG di pengaturan diisi dari profil; yang sudah terisi tidak
   *      ditimpa. Jumlah kolom yang terisi disimpan di `profileSyncedCount`.
   *   6. Simpan hasil ke state; ubah angka gaji menjadi teks untuk kolom.
   *   7. Bila langkah 3 gagal: tampilkan pesan galat, BUKAN data contoh.
   * Efek samping: dua panggilan jaringan; tidak menulis ke server.
   * Kalau diubah: menghapus `setLoading(false)` di `finally` membuat halaman macet di pemuat; mengisi `settings` dengan
   * data contoh saat galat berisiko menimpa data asli ketika pengguna menekan Simpan.
   */
  const loadSettings = async () => {
    // Mulai: tampilkan pemuat dan hapus galat lama (penting saat dipanggil ulang lewat "Coba lagi").
    // Nyalakan layar memuat.
    setLoading(true);
    // Hapus galat lama.
    setLoadError("");
    // try: galat jaringan atau server ditangkap di catch di bawah.
    try {
      // Mode demo tidak memanggil server. `return` di dalam `try` tetap menjalankan `finally`.
      if (isMockMode()) {
        // Mode demo: pakai pengaturan contoh.
        setSettings(mockAutomationSettings);
        // Isi teks gaji dari angka contoh.
        setSalaryText({ desired_salary: numberToText(mockAutomationSettings.desired_salary), current_ctc: numberToText(mockAutomationSettings.current_ctc) });
        // Selesai.
        return;
      }
      // `await` = tunggu respons selesai. `data` bertipe AutomationSettings.
      // Ambil pengaturan agen dari backend.
      const data = await automationApi.getSettings();
      // Profil dibaca terpisah dan toleran galat: bentuk `Record<string, unknown> | null` = objek bebas atau tidak ada.
      // profileRow: baris profil untuk melengkapi kolom kosong (null bila gagal).
      let profileRow: Record<string, unknown> | null = null;
      // try: galat membaca profil diabaikan.
      try {
        // `supabase.auth.getUser()` mengambil pengguna dari sesi (destructuring bersarang `{ data: { user } }`).
        // Ambil pengguna yang login.
        const { data: { user } } = await supabase.auth.getUser();
        // `user?.id` = optional chaining: bila `user` null, hasilnya undefined (bukan galat).
        // Bila ada pengguna:
        if (user?.id) {
          // Padanan SQL: SELECT full_name, phone, location, linkedin_url, portfolio_url FROM profiles WHERE id = :uid
          // LIMIT 1. `maybeSingle()` = ambil satu baris atau null bila tidak ada (tidak melempar galat bila kosong).
          // Baris yang lolos RLS (aturan keamanan Postgres per baris) hanya milik pengguna sendiri.
          // Baca satu baris profil.
          // Padanan Eloquent: `Profile::where('id', $uid)->first(['full_name', 'phone', 'location', 'linkedin_url', 'portfolio_url'])`. Kalau diubah: bila `.eq("id", user.id)` dihapus, pembatasan baris hanya dari RLS; galat kueri tidak diperiksa (hanya `data` yang diambil), sehingga kegagalan terlihat sebagai profil kosong.
          const { data: pRow } = await supabase
            // FROM profiles.
            .from("profiles")
            // SELECT kolom identitas.
            .select("full_name, phone, location, linkedin_url, portfolio_url")
            // WHERE id = :uid.
            .eq("id", user.id)
            // Maksimal satu baris.
            .maybeSingle();
          // `as ... | null` = type assertion (memberi tahu TypeScript bentuk datanya). `?? null` = pakai null bila hasilnya
          // undefined atau null.
          // Simpan baris profil (null bila kosong).
          profileRow = (pRow as Record<string, unknown> | null) ?? null;
        // Baris profil hanya pelengkap; kegagalannya tidak menghalangi pengaturan.
        }
      // Pembacaan profil boleh gagal tanpa menghentikan halaman.
      } catch {
        // Galat membaca profil sengaja ditelan: profil hanya pelengkap, bukan syarat, jadi halaman tetap jalan tanpanya.
        // Galat dianggap tidak ada profil.
        profileRow = null;
      }
      // Destructuring dengan ganti nama: `settings` dari hasil dinamai `mergedSettings`; `syncedFields` = daftar nama kolom
      // yang diisi dari profil.
      // Lengkapi kolom identitas yang kosong dari profil.
      const { settings: mergedSettings, syncedFields } = mergeIdentityFromProfile(data, profileRow);
      // Simpan pengaturan hasil gabungan.
      setSettings(mergedSettings);
      // Catat berapa kolom yang diisi dari profil.
      setProfileSyncedCount(syncedFields.length);
      // Gaji disimpan sebagai angka di server, tetapi dikolom diketik sebagai teks bebas: ubah angka -> teks (kosong bila null/0).
      // Ubah angka gaji menjadi teks isian.
      setSalaryText({ desired_salary: numberToText(data.desired_salary), current_ctc: numberToText(data.current_ctc) });
      // Hapus galat gaji.
      setSalaryErrors({});
    // Pengaturan tidak bisa dibaca: siapkan pesan galat, bukan nilai contoh.
    } catch (error) {
      // Galat memuat pengaturan.
      // (komentar lama di bawah) Galat memuat (jaringan, 401, 5xx) diterjemahkan jadi pesan Indonesia untuk `ErrorState`.
      // Jangan tampilkan pengaturan contoh: pengguna bisa menyimpannya menimpa pengaturan aslinya.
      // Simpan pesan galat ramah pengguna.
      setLoadError(describeApiError(error, 'Pengaturan agen belum bisa dimuat.'));
    // Apa pun hasil pemuatan, status memuat harus diakhiri.
    } finally {
      // finally: matikan layar memuat apa pun hasilnya.
      // Selalu jalan, sukses ataupun gagal: pemuat dimatikan.
      // Matikan layar memuat.
      setLoading(false);
    }
  };

  /**
   * handleSave : memvalidasi gaji lalu menyimpan SEMUA pengaturan ke server.
   *
   * Parameter: tidak ada. Nilai kembali: Promise<void>.
   * Langkah kerja:
   *   1. Ubah teks gaji menjadi angka dengan `parseIndonesianSalary` (hasil null bila format tak dikenal atau kosong).
   *   2. Bila teks tidak kosong tetapi hasilnya null, catat pesan galat untuk kolom itu. Bila ada galat: tampilkan,
   *      munculkan toast, dan BERHENTI (tidak menyimpan apa pun).
   *   3. Gabungkan `settings` dengan dua angka gaji (`{ ...settings, desired_salary, current_ctc }`; spread menyalin
   *      semua properti lalu dua properti terakhir menimpa).
   *   4. `automationApi.updateSettings`: PUT /api/automation/settings. Di backend, hanya kolom daftar putih yang ditulis
   *      ke `user_automation_settings` (kurang lebih `INSERT ... ON CONFLICT (user_id) DO UPDATE`, lihat backend).
   *   5. Sukses: perbarui state, tampilkan toast hijau 2 detik, tandai `savedOnce`. Gagal: toast merah berisi pesan.
   *   6. `finally`: matikan `saving`.
   * Efek samping: menulis basis data lewat backend. Karena yang dikirim seluruh `settings`, kolom identitas yang diisi
   * otomatis dari profil juga ikut tersimpan saat tombol ini ditekan.
   * Mode demo: tidak memanggil server.
   * Kalau diubah: bila validasi gaji dilewati, teks seperti "6,5" bisa terkirim sebagai nilai salah; kolom gaji yang
   * dikosongkan tersimpan sebagai null (bukan 0), karena `parseIndonesianSalary("")` menghasilkan null.
   */
  const handleSave = async () => {
    // `null` berarti kosong atau format tidak dikenal. Dua pemanggilan terpisah untuk gaji yang diharapkan dan gaji sekarang (CTC).
    // desiredSalary: angka dari teks gaji yang diharapkan (null bila kosong atau format salah).
    const desiredSalary = parseIndonesianSalary(salaryText.desired_salary);
    // currentCtc: angka dari teks gaji saat ini.
    const currentCtc = parseIndonesianSalary(salaryText.current_ctc);
    // Penampung galat per kolom (kunci = nama kolom).
    // nextSalaryErrors: penampung galat gaji.
    const nextSalaryErrors: Record<string, string> = {};
    // Galat hanya bila ada teks (`.trim()` tidak kosong) tetapi hasil urai null. Kolom kosong boleh (berarti dikosongkan).
    // Galat bila ada teks tetapi tidak bisa diurai (gaji yang diharapkan).
    if (salaryText.desired_salary.trim() && desiredSalary === null) nextSalaryErrors.desired_salary = "Format gaji belum dikenali. Contoh: 5.000.000 atau 6,5 jt.";
    // Galat bila ada teks tetapi tidak bisa diurai (gaji saat ini).
    if (salaryText.current_ctc.trim() && currentCtc === null) nextSalaryErrors.current_ctc = "Format gaji belum dikenali. Contoh: 5.000.000 atau 6,5 jt.";
    // `Object.keys(x).length` = jumlah kunci; benar (tidak nol) berarti ada galat.
    // Bila ada galat gaji:
    if (Object.keys(nextSalaryErrors).length) {
      // tampilkan galat di kolom,
      setSalaryErrors(nextSalaryErrors);
      // beri tahu lewat toast,
      toast.error("Periksa format gaji sebelum menyimpan.");
      // batalkan simpan.
      return;
    }
    // Hapus galat gaji lama.
    setSalaryErrors({});
    // Spread `...settings` menyalin semua pengaturan; dua properti berikutnya menimpa gaji dengan angka hasil urai.
    // nextSettings: salinan pengaturan dengan gaji berupa angka.
    const nextSettings = { ...settings, desired_salary: desiredSalary, current_ctc: currentCtc };
    // Nyalakan status menyimpan.
    setSaving(true);
    // try: galat server ditangkap di catch di bawah.
    try {
      // Mode demo tidak mengirim ke server.
      // Hanya akun nyata yang mengirim ke server.
      if (!isMockMode()) {
        // Simpan ke backend.
        await automationApi.updateSettings(nextSettings);
      }
      // Perbarui state dengan nilai yang sudah tersimpan (gaji kini berupa angka).
      // Perbarui state dengan nilai tersimpan.
      setSettings(nextSettings);
      // Tampilkan toast hijau.
      setShowSaved(true);
      // Tandai sudah pernah menyimpan.
      setSavedOnce(true);
      // Sembunyikan toast hijau setelah 2000 ms.
      // Sembunyikan toast sesudah 2 detik.
      // Tanda "tersimpan" hilang sendiri sesudah 2 detik.
      setTimeout(() => setShowSaved(false), 2000);
    // Penyimpanan gagal: pengguna harus tahu perubahannya belum tersimpan.
    } catch (error) {
      // Galat menyimpan.
      // Galat jaringan atau server diterjemahkan `describeApiError` jadi pesan Indonesia dan ditampilkan sebagai toast merah.
      // Tampilkan galat ramah pengguna.
      toast.error(describeApiError(error, 'Pengaturan belum tersimpan.'));
    // Lepaskan status menyimpan supaya tombol bisa dipakai lagi.
    } finally {
      // finally: tombol Simpan aktif lagi.
      // Selalu jalan: tombol Simpan aktif lagi.
      // Aktifkan lagi tombol Simpan.
      setSaving(false);
    }
  };

  /**
   * updateField : mengubah SATU kolom pada objek `settings` (dipanggil `onChange` tiap isian).
   *
   * Parameter: `field` = nama kolom yang valid (`keyof AutomationSettings` = gabungan semua nama properti interface itu,
   * jadi salah ketik nama kolom ditolak TypeScript); `value` = nilai baru (`unknown` = tipe apa saja).
   * Nilai kembali: tidak ada. Hanya mengubah state; belum ke server (server baru dikirimi saat `handleSave`).
   * `setSettings((prev) => ({ ...prev, [field]: value }))`: bentuk fungsi menjamin memakai nilai terbaru; `[field]`
   * = nama properti dihitung (computed key); spread menyalin properti lama lalu menimpa satu.
   * Kalau diubah: bila memakai `setSettings({ ...settings, ... })`, dua perubahan beruntun dalam satu ketikan bisa
   * saling menimpa karena memakai `settings` lama.
   */
  const updateField = (field: keyof AutomationSettings, value: unknown) => {
    // Ubah satu kolom pengaturan: salin yang lama, timpa satu kolom (`[field]` = nama kolom dinamis).
    setSettings((prev) => ({ ...prev, [field]: value }));
  };

  // Keluaran 1: pemuat. `role="status"` dan `aria-live="polite"` memberi tahu pembaca layar. Dibungkus <AppShell>
  // supaya sidebar tetap tampil selama memuat.
  if (loading) {
    // Kembalikan layar memuat.
    return (
      // Kerangka halaman.
      <AppShell>
        {/* Wadah tengah layar; role status dan aria-live untuk pembaca layar. */}
        <div className="flex items-center justify-center h-[60vh]" role="status" aria-live="polite">
          {/* Spinner berputar. */}
          <Loader2 className="h-8 w-8 animate-spin text-[#0A5BE0]" aria-hidden="true" />
          {/* Teks "Memuat pengaturan agen...". */}
          <span className="ml-3 text-muted-foreground">Memuat pengaturan agen...</span>
        </div>
      </AppShell>
    );
  }

  // Keluaran 2: memuat gagal. Bukan data contoh (lihat komentar di loadSettings). `onRetry={loadSettings}` meneruskan
  // fungsi tanpa memanggilnya: tombol "Coba lagi" memanggilnya saat diklik.
  if (loadError) {
    // Kembalikan layar galat.
    return (
      // Kerangka halaman.
      <AppShell>
        {/* Kepala halaman. */}
        <header className="mb-6">
          {/* Judul halaman. */}
          <h1 className="text-2xl md:text-3xl font-bold">Pengaturan Agen</h1>
        </header>
        {/* ErrorState: onRetry memanggil loadSettings. */}
        <ErrorState title="Pengaturan agen belum bisa dimuat" message={loadError} onRetry={loadSettings} />
      </AppShell>
    );
  }

  // STRUKTUR TAMPILAN (JSX utama; JSX tidak boleh dikomentari di dalam markup, jadi dijelaskan di sini):
  //   1. <AppShell>: kerangka halaman (sidebar, header).
  //   2. Toast "Pengaturan disimpan!" (hijau, melayang di kanan atas): tampil bila `showSaved` benar.
  //   3. Header: tautan kembali (<ReturnLink>), judul, dan satu kalimat penjelasan.
  //   4. Deretan tombol tab: `tabs.map(...)` menggambar satu tombol per tab. `const Icon = tab.icon` karena komponen JSX
  //      harus berawalan huruf besar. `aria-selected` memberi tahu pembaca layar tab mana yang aktif.
  //   5. Kartu isi. Pembungkus dalam memakai `key={tabKey}` (memicu animasi ulang) dan kelas `animate-slide-right` atau
  //      `animate-slide-left` menurut `direction`. Di dalamnya hanya SATU blok yang tampil menurut `activeTab`
  //      (pola `{kondisi && (...)}` = tampil bila benar, seperti @if di Blade):
  //        - 'personal': delapan InputField identitas, plus catatan "N kolom identitas dilengkapi otomatis dari Profil Saya"
  //          bila `profileSyncedCount > 0`.
  //        - 'answers': pengalaman, SelectField visa, dua kolom gaji (teks bebas + pesan galat), masa pemberitahuan
  //          (type number, 0 sah), LinkedIn, situs, dan textarea surat lamaran bawaan. Penanda STATUS UAT-051 (masa
  //          pemberitahuan) dan UAT-040 (lokasi pencarian) di dalam JSX menandai perbaikan yang masih menunggu uji E2E;
  //          komentar itu sengaja dibiarkan persis di atas elemennya.
  //        - 'search': CommaListField kata kunci, InputField lokasi pencarian (dengan petunjuk), dua CommaListField daftar hindar.
  //        - 'behavior': catatan tetap "Selalu minta persetujuan sebelum mengirim" (bukan saklar), satu ToggleField
  //          `pause_at_failed_question` (bawaan hidup lewat `?? true`: bila nilainya undefined, dianggap true), dan
  //          catatan tentang ekstensi browser untuk situs yang memerlukan login.
  //        - 'ai': komponen <AITierDisplay /> (hanya tampilan).
  //   6. Baris bawah: bila `savedOnce` dan bukan tab AI, tampil <ReturnLink>. Di tab AI muncul teks "Model AI dipilih otomatis
  //      sesuai paketmu"; di tab lain muncul tombol "Simpan Pengaturan" (nonaktif saat `saving`, ikon pemutar saat menyimpan).
  // Catatan: `settings.xxx || ''` memberi string kosong bila nilainya kosong/undefined, supaya kolom React tetap
  // "terkontrol" (selalu punya nilai). `onChange={(v: string) => updateField(...)}` meneruskan teks baru ke state.
  // Gambar halaman.
  return (
    // Seluruh halaman dibungkus kerangka AppShell.
    <AppShell>
      {/* Save Toast */}
      {/* Toast hijau, hanya bila showSaved. */}
      {showSaved && (
        // Kotak toast melayang di kanan atas.
        <div className="fixed top-4 right-4 z-50 bg-green-500 text-white px-4 py-3 rounded-xl shadow-lg flex items-center gap-2 animate-[fadeInUp_0.3s_ease-out]">
          {/* Ikon centang. */}
          <CheckCircle2 className="h-4 w-4" />
          {/* Teks toast. */}
          <span className="text-sm font-semibold" role="status">Pengaturan disimpan!</span>
        </div>
      )}

      {/* Kepala halaman. */}
      <header className="mb-6">
        {/* Tautan kembali ke Persetujuan (tampil hanya bila datang dari sana). */}
        <ReturnLink search={returnSearch} className="mb-2 -ml-0.5" />
        {/* Judul halaman. */}
        <h1 className="text-2xl md:text-3xl font-bold">Pengaturan Agen</h1>
        {/* Kalimat penjelas. */}
        <p className="text-muted-foreground text-sm mt-1">
          {/* Kalimat penjelas halaman. */}
          Atur data dan preferensi yang dipakai agen saat mencari lowongan dan mengisi formulir lamaran
        </p>
      </header>

      {/* Tabs */}
      {/* Deretan tombol tab; role tablist untuk pembaca layar. */}
      <div role="tablist" aria-label="Bagian pengaturan" className="flex gap-2 mb-6 overflow-x-auto pb-1">
        {/* .map menggambar satu tombol per tab. */}
        {tabs.map((tab) => {
          // Icon: komponen ikon tab.
          const Icon = tab.icon;
          // isActive: tab ini yang terbuka.
          const isActive = activeTab === tab.id;
          // Kembalikan satu tombol.
          return (
            // Tombol tab: onClick memanggil handleTabChange; aria-selected menandai tab aktif.
            // key unik per tab.
            // type: Bukan tombol kirim form.
            // role: Dibaca sebagai tab oleh pembaca layar.
            // aria-selected: Menandai tab aktif.
            // onClick: Klik pindah tab.
            // className: Awal kelas tampilan.
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => handleTabChange(tab.id)}
              className={`flex min-h-11 items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition-all duration-200 ${
                // Bila tab aktif:
                isActive
                  // biru.
                  ? 'bg-[#0A5BE0] text-white shadow-lg shadow-[#0A5BE0]/20'
                  // Bila tidak: abu-abu.
                  : 'bg-black/[4%] text-muted-foreground border-2 border-black/[8%] hover:bg-black/[7%]'
              // Akhir template string.
              }`}
            >
              {/* Ikon tab. */}
              <Icon className="h-4 w-4" aria-hidden="true" />
              {/* Nama tab. */}
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Content */}
      {/* Kartu isi. */}
      <div className="glass rounded-2xl p-5 md:p-6 overflow-hidden">
        {/* Wadah isi; key=tabKey memutar ulang animasi tiap ganti tab. */}
        {/* key berganti membuat isi dipasang ulang sehingga animasi diputar lagi. */}
        {/* className: Arah animasi mengikuti arah pindah tab. */}
        <div
          key={tabKey}
          className={direction === 'next' ? 'animate-slide-right' : 'animate-slide-left'}
        >
          {/* Tab Data Pribadi. */}
          {activeTab === 'personal' && (
            // Wadah.
            <div className="space-y-4">
              {/* Judul bagian. */}
              <h2 className="text-lg font-bold flex items-center gap-2">
                {/* Judul tab Data Pribadi. */}
                <User className="h-5 w-5 text-[#0A5BE0]" aria-hidden="true" /> Data Pribadi
              </h2>
              {/* Kalimat penjelas. */}
              <p className="text-sm text-muted-foreground">Data ini dipakai agen untuk mengisi formulir lamaran. Isi seperlunya.</p>
              {/* Catatan kolom identitas yang diisi dari profil, hanya bila ada. */}
              {profileSyncedCount > 0 && (
                // Kotak catatan.
                // data-testid: Penanda untuk tes.
                // className: Kelas tampilan.
                <div
                  data-testid="profile-identity-sync-note"
                  className="rounded-xl border border-[#0A5BE0]/25 bg-[#0A5BE0]/5 px-4 py-3 text-xs text-foreground"
                >
                  {/* Memberi tahu berapa kolom yang diisikan otomatis dari profil. */}
                  {profileSyncedCount} kolom identitas kosong dilengkapi otomatis dari{" "}
                  {/* Tautan ke halaman Profil. */}
                  <Link to="/profile" className="font-semibold text-[#0A5BE0] underline">Profil Saya</Link>. Tekan{" "}
                  {/* Mengingatkan bahwa isian otomatis itu belum tersimpan. */}
                  <strong className="font-semibold">Simpan Pengaturan</strong> bila ingin menyimpannya di sini.
                </div>
              )}
              {/* Grid delapan kolom identitas. */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Kolom nama depan: value dari settings; onChange memanggil updateField. */}
                <InputField label="Nama depan" value={settings.first_name || ''} onChange={(v: string) => updateField('first_name', v)} />
                {/* Kolom nama belakang. */}
                <InputField label="Nama belakang" value={settings.last_name || ''} onChange={(v: string) => updateField('last_name', v)} />
                {/* Kolom nomor telepon. */}
                <InputField label="Nomor telepon" value={settings.phone_number || ''} onChange={(v: string) => updateField('phone_number', v)} icon={Sparkles} />
                {/* Kolom kota tempat tinggal. */}
                <InputField label="Kota tempat tinggal" value={settings.current_city || ''} onChange={(v: string) => updateField('current_city', v)} icon={MapPin} />
                {/* Kolom alamat jalan. */}
                <InputField label="Alamat jalan" value={settings.street || ''} onChange={(v: string) => updateField('street', v)} />
                {/* Kolom provinsi. */}
                <InputField label="Provinsi" value={settings.state || ''} onChange={(v: string) => updateField('state', v)} />
                {/* Kolom kode pos. */}
                <InputField label="Kode pos" value={settings.zipcode || ''} onChange={(v: string) => updateField('zipcode', v)} />
                {/* Kolom negara. */}
                <InputField label="Negara" value={settings.country || ''} onChange={(v: string) => updateField('country', v)} />
              </div>
            </div>
          )}

          {/* Tab Jawaban Lamaran. */}
          {activeTab === 'answers' && (
            // Wadah.
            <div className="space-y-4">
              {/* Judul bagian. */}
              <h2 className="text-lg font-bold flex items-center gap-2">
                {/* Judul tab jawaban untuk formulir lamaran. */}
                <FileText className="h-5 w-5 text-[#0A5BE0]" aria-hidden="true" /> Jawaban Lamaran
              </h2>
              {/* Kalimat penjelas. */}
              <p className="text-sm text-muted-foreground">Jawaban tetap untuk pertanyaan yang sering muncul di formulir lamaran</p>
              {/* Wadah kolom. */}
              <div className="space-y-4">
                {/* Kolom lama pengalaman (tahun). */}
                <InputField label="Lama pengalaman kerja (tahun)" value={settings.years_of_experience || ''} onChange={(v: string) => updateField('years_of_experience', v)} />
                {/* Pilihan sponsor visa: nilai dari visaSelectValue, disimpan lewat visaValueToStore. */}
                {/* Label pilihan. */}
                {/* value: Nilai dari database diubah ke bentuk yang dipakai menu pilihan. */}
                {/* options: Daftar pilihan. */}
                {/* onChange: Saat diganti, nilai diubah kembali ke bentuk penyimpanan lalu dimasukkan ke state. Setara mutator di model Eloquent. */}
                <SelectField 
                  label="Butuh sponsor visa kerja?" 
                  value={visaSelectValue(settings.require_visa)}
                  options={VISA_OPTIONS}
                  onChange={(v: string) => updateField('require_visa', visaValueToStore(v))}
                />
                {/* Dua kolom gaji. */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Kolom gaji yang diharapkan: teks bebas, onChange menyimpan teks mentah dan menghapus galatnya. */}
                  <InputField label="Gaji yang diharapkan (Rp, sesuai isian formulir)" type="text" inputMode="decimal" value={salaryText.desired_salary} onChange={(v: string) => { setSalaryText((p) => ({ ...p, desired_salary: v })); setSalaryErrors((p) => ({ ...p, desired_salary: "" })); }} error={salaryErrors.desired_salary} placeholder="Contoh: 5.000.000 atau 6,5 jt" icon={DollarSign} />
                  {/* Kolom gaji saat ini: teks bebas, onChange menyimpan teks mentah dan menghapus galatnya. */}
                  <InputField label="Gaji saat ini (Rp)" type="text" inputMode="decimal" value={salaryText.current_ctc} onChange={(v: string) => { setSalaryText((p) => ({ ...p, current_ctc: v })); setSalaryErrors((p) => ({ ...p, current_ctc: "" })); }} error={salaryErrors.current_ctc} placeholder="Contoh: 5.000.000 atau 6,5 jt" icon={DollarSign} />
                </div>
                {/* STATUS UAT-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/settingsForm.test.ts) | E2E BELUM */}
                {/* Kolom masa pemberitahuan (hari): angka, 0 sah, diurai parseNoticePeriod. */}
                <InputField label="Masa pemberitahuan (hari)" type="number" value={noticePeriodToText(settings.notice_period)} onChange={(v: string) => updateField('notice_period', parseNoticePeriod(v))} placeholder="Misalnya 30. Isi 0 bila bisa langsung" icon={Clock} />
                {/* Kolom alamat profil LinkedIn. */}
                <InputField label="Alamat profil LinkedIn" value={settings.linkedin_url || ''} onChange={(v: string) => updateField('linkedin_url', v)} />
                {/* Kolom situs web atau portofolio. */}
                <InputField label="Situs web atau portofolio" value={settings.website || ''} onChange={(v: string) => updateField('website', v)} />
                {/* Kolom surat lamaran bawaan. */}
                <div>
                  {/* Label textarea. */}
                  <label htmlFor="setting-cover-letter" className="text-sm font-medium text-foreground">Surat lamaran bawaan</label>
                  {/* Textarea terkontrol: value dari settings.cover_letter; onChange memanggil updateField. */}
                  {/* id untuk label. */}
                  {/* rows: Enam baris. */}
                  {/* value: Isi dari state; `|| ''` karena kotak tidak menerima null. */}
                  {/* onChange: Tiap ketikan disimpan lewat updateField; baru masuk database saat tombol Simpan ditekan. Setara $request->input('cover_letter') yang dikirim sekali saat submit. */}
                  {/* placeholder: Teks contoh. */}
                  {/* className: Kelas tampilan. */}
                  <textarea
                    id="setting-cover-letter"
                    rows={6}
                    value={settings.cover_letter || ''}
                    onChange={(e) => updateField('cover_letter', e.target.value)}
                    placeholder="Templat surat lamaran bawaanmu..."
                    className="mt-1.5 w-full rounded-xl bg-black/[4%] border-2 border-black/[8%] p-4 text-base md:text-sm focus:border-[#0A5BE0]/40 focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/10 transition-all resize-y"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Tab Pencarian. */}
          {activeTab === 'search' && (
            // Wadah.
            <div className="space-y-4">
              {/* Judul bagian. */}
              <h2 className="text-lg font-bold flex items-center gap-2">
                {/* Judul tab pencarian. */}
                <Search className="h-5 w-5 text-[#0A5BE0]" aria-hidden="true" /> Preferensi Pencarian
              </h2>
              {/* Kalimat penjelas dan tautan ke Profil. */}
              <p className="text-sm text-muted-foreground">
                {/* Penjelasan bahwa sebagian bisa diisi dari Profil. */}
                Target gaji dasar &amp; tipe pekerjaan juga bisa dilengkapi dari{' '}
                {/* Tautan ke Profil. */}
                <Link to="/profile" className="font-semibold text-[#0A5BE0] underline">
                  {/* Teks tautan. */}
                  Profil Saya (Langkah 4 — Preferensi)
                </Link>.
              </p>
              {/* Wadah kolom. */}
              <div className="space-y-4">
                {/* CommaListField: kata kunci pencarian, teks dipisah koma diubah menjadi daftar. */}
                {/* Label. */}
                {/* value: Nilai berupa daftar (array). */}
                {/* onChange: Teks dipisah koma diubah menjadi array lalu disimpan ke search_keywords. */}
                {/* placeholder: Teks contoh. */}
                <CommaListField
                  label="Kata kunci pencarian (pisahkan dengan koma)"
                  value={settings.search_keywords}
                  onChange={(list: string[]) => updateField('search_keywords', list)}
                  placeholder="Software Engineer, React Developer, Full Stack"
                />
                {/* STATUS UAT-040: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/searchLocation.test.ts) | E2E BELUM */}
                {/* Kolom lokasi pencarian dengan petunjuk dan placeholder. */}
                {/* Label. */}
                {/* value: Nilai lokasi. */}
                {/* onChange: Simpan ke search_location. */}
                {/* placeholder: Teks contoh. */}
                {/* hint: Petunjuk di bawah kotak. */}
                {/* icon: Ikon. */}
                <InputField 
                  label="Lokasi pencarian" 
                  value={settings.search_location || ''} 
                  onChange={(v: string) => updateField('search_location', v)} 
                  placeholder={SETTINGS_LOCATION_PLACEHOLDER}
                  hint={SETTINGS_LOCATION_HINT}
                  icon={MapPin}
                />
                {/* Pilihan "hanya lamaran cepat" tidak ditampilkan: belum ada pencarian yang memakainya. */}
                {/* CommaListField: perusahaan yang dihindari. */}
                {/* Label. */}
                {/* value: Daftar perusahaan yang dikecualikan. */}
                {/* onChange: Simpan ke blacklist_companies. */}
                <CommaListField
                  label="Perusahaan yang dihindari (pisahkan dengan koma)"
                  value={settings.blacklist_companies}
                  onChange={(list: string[]) => updateField('blacklist_companies', list)}
                />
                {/* CommaListField: kata yang dihindari di lowongan. */}
                {/* Label. */}
                {/* value: Daftar kata terlarang. */}
                {/* onChange: Simpan ke blacklist_words. */}
                <CommaListField
                  label="Kata yang dihindari di lowongan (pisahkan dengan koma)"
                  value={settings.blacklist_words}
                  onChange={(list: string[]) => updateField('blacklist_words', list)}
                />
              </div>
            </div>
          )}

          {/* Tab Perilaku Agen. */}
          {activeTab === 'behavior' && (
            // Wadah.
            <div className="space-y-6">
              {/* Judul bagian. */}
              <h2 className="text-lg font-bold flex items-center gap-2">
                {/* Judul tab perilaku agen. */}
                <Settings className="h-5 w-5 text-[#0A5BE0]" aria-hidden="true" /> Perilaku Agen
              </h2>
              {/* "Selalu pakai jawaban terbaru" tidak ditampilkan: tidak ada bagian server, agen, atau ekstensi yang membacanya. */}
              {/* pause_before_submit tidak lagi ditampilkan sebagai saklar (25 Nov 2026): worker selalu meminta
                  persetujuan sebelum kirim, jadi saklar yang bisa dimatikan menyesatkan. */}
              {/* Catatan tetap: agen selalu minta persetujuan (bukan saklar). */}
              <div className="rounded-lg border border-[#0A5BE0]/20 bg-[#0A5BE0]/5 p-4" data-testid="always-approve-note">
                {/* Aturan yang dikunci: persetujuan manusia selalu wajib (inti human-in-the-loop). */}
                <p className="font-semibold text-sm">Selalu minta persetujuan sebelum mengirim</p>
                {/* Janji kepada pengguna: tanpa tombol Setujui, tidak ada lamaran yang dikirim. */}
                <p className="text-sm text-muted-foreground mt-1">
                  {/* Tidak ada tombol untuk mematikannya. Penegakannya ada di backend, bukan hanya teks ini. */}
                  Agen tidak pernah mengirim lamaran sebelum kamu menekan Setujui. Pengaturan ini tidak bisa dimatikan.
                </p>
              </div>
              {/* Saklar berhenti saat ada pertanyaan yang tak bisa dijawab; bawaan hidup (`?? true`). */}
              {/* Label saklar. */}
              {/* description: Penjelasan saklar. */}
              {/* checked: `??` memakai true bila belum pernah diatur. */}
              {/* onChange: Simpan pilihan ke pause_at_failed_question. */}
              <ToggleField 
                label="Berhenti saat ada pertanyaan yang tak bisa dijawab" 
                description="Agen berhenti bila menemukan pertanyaan formulir yang tidak bisa dijawab dari datamu"
                checked={settings.pause_at_failed_question ?? true}
                onChange={(v: boolean) => updateField('pause_at_failed_question', v)}
              />
              {/* Saklar "Pakai ekstensi otomatis" dihapus (29 Nov 2026): backend tidak lagi membaca extension_auto_use. Ekstensi
                  selalu mengisi otomatis sesudah Setujui, jadi yang tersisa hanya penjelasan ini. */}
              {/* Catatan tentang ekstensi browser untuk situs yang perlu login. */}
              <div className="rounded-lg border border-black/[8%] bg-black/[2%] p-4" data-testid="extension-auto-note">
                {/* Judul keterangan ekstensi. */}
                <p className="font-semibold text-sm">Situs yang perlu login memakai ekstensi browser</p>
                {/* Penjelasan peran ekstensi untuk portal yang hanya bisa dilamar dari akun pengguna sendiri. */}
                <p className="text-sm text-muted-foreground mt-1">
                  {/* Menjelaskan alur situs yang perlu login: tetap sesudah disetujui. */}
                  Setelah kamu menekan Setujui, ekstensi mengisi formulirnya otomatis di tab browser kamu lalu mengirimnya. Bila situs menampilkan CAPTCHA atau ada kolom wajib yang belum terjawab, ekstensi berhenti; kamu menyelesaikannya lalu menekan Kirim Sekarang di panel ekstensi.
                </p>
              </div>
            </div>
          )}

          {/* Tab Model AI (hanya tampilan, tanpa isian). */}
          {activeTab === 'ai' && (
            // AITierDisplay: menampilkan paket dan model AI yang dipakai.
            <AITierDisplay />
          )}

          {/* Save Button */}
          {/* Baris bawah: tautan kembali dan tombol simpan. */}
          <div className="mt-6 pt-6 border-t border-black/[6%] flex flex-wrap items-center justify-end gap-3">
            {/* Tautan kembali, hanya sesudah pernah menyimpan dan bukan di tab AI. */}
            {savedOnce && activeTab !== 'ai' && <ReturnLink search={returnSearch} />}
            {/* Di tab AI tampil teks; di tab lain tampil tombol Simpan. */}
            {activeTab === 'ai' ? (
              // Teks bahwa model AI dipilih otomatis sesuai paket.
              <p className="text-xs text-muted-foreground">
                {/* Tab model AI hanya informasi, tidak ada yang disimpan. */}
                Model AI dipilih otomatis sesuai paketmu dan tidak perlu disimpan terpisah.
              </p>
            // Tab lain punya tombol simpan.
            ) : (
              // Tombol Simpan Pengaturan: onClick memanggil handleSave; mati selama menyimpan.
              // onClick: Klik menyimpan seluruh pengaturan.
              // type: Bukan submit bawaan.
              // disabled: Mati selagi menyimpan.
              // className: Kelas tampilan.
              <button
                onClick={handleSave}
                type="button"
                disabled={saving}
                className="min-h-11 px-8 rounded-xl bg-[#0A5BE0] text-white text-sm font-semibold hover:bg-[#0256d3] transition inline-flex items-center gap-2 disabled:opacity-60 shadow-lg shadow-[#0A5BE0]/20 hover:shadow-[#0A5BE0]/30 hover:-translate-y-0.5"
              >
                {/* Spinner saat menyimpan, ikon simpan bila tidak. */}
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                {/* Tulisan tombol menurut status menyimpan. */}
                {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
              </button>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

/**
 * InputField : kolom isian satu baris berlabel yang dipakai hampir semua isian halaman ini.
 *
 * Props (objek di-destructure; tipenya `any`, jadi TypeScript tidak memeriksanya):
 *   - label       : teks label.
 *   - value       : nilai yang tampil (string).
 *   - onChange    : fungsi `(teksBaru: string) => void`, dipanggil tiap ketikan.
 *   - onBlur      : opsional, dipanggil saat kolom ditinggalkan (dipakai CommaListField untuk merapikan teks).
 *   - type        : jenis input HTML (bawaan 'text'; 'number' untuk masa pemberitahuan).
 *   - inputMode   : petunjuk papan ketik ponsel; bila tidak diberikan dan type 'number', dipakai 'numeric'.
 *   - placeholder : teks contoh.
 *   - icon        : opsional, komponen ikon di sebelah label (`icon: Icon` = destructuring dengan ganti nama
 *                   agar bisa ditulis <Icon /> karena komponen harus berawalan huruf besar).
 *   - error       : opsional, pesan galat merah di bawah kolom; juga menyalakan `aria-invalid`.
 *   - hint        : opsional, petunjuk abu-abu; disembunyikan bila ada galat.
 * Nilai kembali: JSX label + input + pesan.
 * Kalau diubah: `useId()` menghasilkan id unik per kolom supaya klik label memfokuskan kolom yang benar dan pembaca layar
 * membacakan labelnya; mengganti id tetap membuat dua kolom berbagi id.
 */
// Komponen bantu. Setiap label terhubung ke kolomnya lewat htmlFor/id (useId), dan sakelar memakai role="switch".
function InputField({ label, value, onChange, onBlur, type = 'text', inputMode, placeholder = '', icon: Icon, error, hint }: any) {
  // useId = hook React yang menghasilkan id unik dan stabil (mis. ":r1:"), dipakai untuk pasangan htmlFor/id.
  // id: id unik dari useId untuk menghubungkan label dan input.
  const id = useId();
  // Kembalikan satu kolom.
  return (
    // Wadah kolom.
    <div>
      {/* Label kolom; htmlFor mengarah ke id input. */}
      <label htmlFor={id} className="text-sm font-medium text-foreground flex items-center gap-1.5">
        {/* Ikon kolom, bila ada. */}
        {Icon && <Icon className="h-3.5 w-3.5 text-[#0A5BE0]" aria-hidden="true" />}
        {/* Teks label. */}
        {label}
      </label>
      {/* Input terkontrol: value dari induk; onChange meneruskan teks ke induk; aria-invalid bila ada galat. */}
      {/* id untuk label. */}
      {/* type: Jenis input. */}
      {/* inputMode: Jenis papan ketik di ponsel. */}
      {/* value: Isi kotak dari props value (dikendalikan induk). */}
      {/* onChange: Kirim teks baru ke induk. */}
      {/* onBlur: Dipanggil saat kursor keluar kotak. */}
      {/* placeholder: Teks contoh. */}
      {/* aria-invalid: Menandai isian salah. */}
      {/* className: Kelas tampilan. */}
      <input
        id={id}
        type={type}
        inputMode={inputMode ?? (type === 'number' ? 'numeric' : undefined)}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        className="mt-1.5 w-full h-12 rounded-xl bg-black/[4%] border-2 border-black/[8%] px-4 text-base md:text-sm focus:border-[#0A5BE0]/40 focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/10 transition-all hover:border-black/[12%]"
      />
      {/* Petunjuk, hanya bila tidak ada galat. */}
      {hint && !error && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      {/* Pesan galat, bila ada. */}
      {error && <p className="mt-1 text-xs text-red-600" role="alert">{error}</p>}
    </div>
  );
}

// Catatan tambahan untuk CommaListField. Props: `label` (teks label), `value` (daftar string dari state pengaturan; bisa
// kosong atau null), `onChange(list)` (menerima daftar hasil urai), `placeholder` (opsional). Tipe props ditulis
// langsung sebagai tipe objek di parameter. Nilai kembali: <InputField> dengan teks gabungan.
// Alur: teks mentah disimpan di state lokal `text`; setiap ketikan memperbarui `text` dan memanggil `onChange` dengan
// hasil `parseCommaList` (misalnya "React, Node ,, Go" -> ["React", "Node", "Go"]). Saat kolom ditinggalkan (onBlur),
// teks dirapikan menjadi "React, Node, Go". Server menerima daftar string, bukan teks.
// Kalau diubah: bila teks mentah tidak disimpan lokal (langsung dari `value`), koma dan spasi yang baru diketik
// langsung hilang karena daftar disusun ulang tiap ketikan.
/**
 * Kolom daftar dipisah koma. Teks mentah disimpan di kolom ini sendiri, jadi spasi dan koma yang baru diketik
 * tidak hilang. Daftar hasil urai dikirim ke pengaturan setiap ketikan (Simpan selalu membawa isi terbaru), dan
 * teks dirapikan ("a, b") saat kolom ditinggalkan.
 */
function CommaListField({ label, value, onChange, placeholder }: { label: string; value?: string[] | null; onChange: (list: string[]) => void; placeholder?: string }) {
  // Lazy initializer: `useState(() => ...)` menjalankan fungsinya sekali saat render pertama. Isi awal = daftar dari
  // pengaturan digabung jadi teks "a, b".
  // text: teks mentah yang diketik (nilai awal dari daftar).
  const [text, setText] = useState(() => listToText(value));
  // useEffect dengan dependensi `[value]`: jalan setiap `value` (daftar dari luar) berubah, misalnya setelah data selesai
  // dimuat dari server. Tanpa efek ini, kolom tetap kosong karena nilai awal `useState` hanya dipakai sekali.
  // Efek: sinkronkan teks bila daftar dari luar berubah.
  useEffect(() => {
    // Isi dari luar (data baru dimuat) menimpa kolom hanya bila berbeda dari yang sedang diketik.
    // Bentuk fungsi `setText((current) => ...)`: bila daftar dari teks yang sedang diketik SAMA dengan `value`, biarkan
    // teks (supaya koma dan spasi pengguna tidak hilang); bila beda, ganti dengan teks dari `value`.
    // Pertahankan ketikan bila daftar hasil urainya sama; selain itu ganti dengan teks dari value.
    setText((current) => (sameList(parseCommaList(current), value) ? current : listToText(value)));
  // Dependensi [value]: bila daftar dari induk berubah (misalnya baru dimuat), teks di kotak disesuaikan.
  }, [value]);
  // Kembalikan InputField berisi teks gabungan.
  return (
    // InputField: value teks mentah; onChange menyimpan teks dan mengirim daftar hasil urai; onBlur merapikan teks.
    // Label diteruskan.
    // value: Yang ditampilkan adalah teks mentah, agar koma bisa diketik.
    // placeholder: Teks contoh.
    // onChange: Tiap ketikan: simpan teks, dan kirim versi array ke induk. parseCommaList setara array_filter(array_map('trim', explode(',', $teks))) di PHP.
    // onBlur: Saat kursor keluar, teks dirapikan.
    <InputField
      label={label}
      value={text}
      placeholder={placeholder}
      onChange={(v: string) => { setText(v); onChange(parseCommaList(v)); }}
      onBlur={() => setText(listToText(parseCommaList(text)))}
    />
  );
}

/**
 * SelectField : kolom pilihan (dropdown) berlabel. Dipakai untuk "Butuh sponsor visa kerja?".
 *
 * Props (tipe `any`): `label`, `value` (nilai terpilih), `options` (array `{ value, label }`), `onChange(nilaiBaru)`.
 * Nilai kembali: JSX <label> + <select> dengan satu <option> per anggota `options` (`options.map(...)`, `key` unik
 * wajib untuk daftar di React).
 * Kalau diubah: nilai yang disimpan ke database ditentukan pemanggil (`visaValueToStore`), bukan komponen ini.
 */
function SelectField({ label, value, options, onChange }: any) {
  // id: id unik dari useId.
  const id = useId();
  // Kembalikan satu pilihan.
  return (
    // Wadah.
    <div>
      {/* Label pilihan. */}
      <label htmlFor={id} className="text-sm font-medium text-foreground">{label}</label>
      {/* Dropdown terkontrol: value dari induk; onChange meneruskan nilai terpilih. */}
      {/* id untuk label. */}
      {/* value: Pilihan aktif. */}
      {/* onChange: Kirim pilihan baru ke induk. */}
      {/* className: Kelas tampilan. */}
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1.5 w-full h-12 rounded-xl bg-black/[4%] border-2 border-black/[8%] px-4 text-base md:text-sm focus:border-[#0A5BE0]/40 focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/10 transition-all appearance-none cursor-pointer"
      >
        {/* .map menggambar satu opsi per entri options. */}
        {options.map((opt: any) => (
          // Satu opsi.
          <option key={opt.value} value={opt.value}>{opt.label}</option>
        ))}
      </select>
    </div>
  );
}

/**
 * ToggleField : saklar hidup/mati dengan judul dan keterangan.
 *
 * Props (tipe `any`): `label`, `description`, `checked` (boolean), `onChange(boolean baru)`.
 * Nilai kembali: baris berisi teks di kiri dan tombol saklar di kanan. Tombol memakai `role="switch"` dan `aria-checked`
 * agar pembaca layar mengenalinya sebagai saklar. Klik memanggil `onChange(!checked)` (kebalikan nilai sekarang).
 * `aria-labelledby` dan `aria-describedby` menunjuk ke teks lewat `useId`. Bulatan putih bergeser lewat kelas `left-*`.
 * Kalau diubah: komponen ini tidak menyimpan state sendiri (nilai milik pemanggil); mengganti `!checked` dengan nilai tetap
 * membuat saklar tidak bisa dibalik.
 */
function ToggleField({ label, description, checked, onChange }: any) {
  // labelId: id untuk label saklar.
  const labelId = useId();
  // descId: id untuk deskripsi saklar.
  const descId = useId();
  // Kembalikan satu saklar.
  return (
    // Baris saklar.
    <div className="flex items-center justify-between gap-4 py-2 border-b border-black/[4%] last:border-0">
      {/* Teks label dan deskripsi. */}
      <div>
        {/* Label. */}
        <p id={labelId} className="text-sm font-medium">{label}</p>
        {/* Deskripsi. */}
        <p id={descId} className="text-xs text-muted-foreground">{description}</p>
      </div>
      {/* Tombol saklar: role switch; aria-checked menunjukkan hidup atau mati; onClick membalik nilai. */}
      {/* type: Bukan tombol kirim. */}
      {/* role: Dibaca sebagai saklar oleh pembaca layar. */}
      {/* aria-checked: Status hidup atau mati. */}
      {/* aria-labelledby: Nama saklar. */}
      {/* aria-describedby: Penjelasannya. */}
      {/* onClick: Klik membalik nilai. `!checked` = kebalikan nilai sekarang. Setara checkbox di Blade. */}
      {/* className: Warna biru bila hidup. */}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={descId}
        onClick={() => onChange(!checked)}
        className={`relative h-11 w-14 shrink-0 rounded-full transition-colors duration-200 ${checked ? 'bg-[#0A5BE0]' : 'bg-black/[12%]'}`}
      >
        {/* Bulatan geser; posisinya berubah menurut checked. */}
        {/* aria-hidden: Hiasan saja. */}
        {/* className: Bulatan bergeser ke kanan bila hidup. */}
        <span
          aria-hidden="true"
          className={`absolute top-1/2 h-6 w-6 -translate-y-1/2 rounded-full bg-white shadow-sm transition-all duration-200 ${checked ? 'left-[calc(100%-1.75rem)]' : 'left-1'}`}
        />
      </button>
    </div>
  );
}

/**
 * AITierDisplay : isi tab "Model AI". Hanya tampilan (tidak ada yang disimpan di tab ini).
 *
 * Props: tidak ada. Nilai kembali: lencana paket (Gratis atau Pro), daftar model berurutan, dan catatan.
 * Langkah kerja:
 *   1. State `tier` bernilai awal 'free' (atau 'pro' bila mode demo dan paket contoh pro).
 *   2. Efek sekali jalan membaca paket pengguna dari Supabase, padanan SQL:
 *      `SELECT ai_model_tier FROM subscriptions WHERE user_id = :uid LIMIT 1`. Hasil 'pro' menjadi 'pro'; selain itu 'free'.
 *   3. `tierConfig[tier]` memilih gaya lencana; `PLAN_MODELS[tier]` memilih daftar model dari src/lib/planInfo.ts.
 *   4. Daftar model digambar berurutan (nomor 1, 2, 3 = urutan percobaan, termasuk model cadangan bila yang utama gagal).
 * Catatan: daftar ini penjelasan untuk pengguna; urutan model yang dijalankan sebenarnya ada di Edge Function
 * generate-application, worker, dan backend (lihat komentar src/lib/planInfo.ts).
 * Kalau diubah: kolom `subscriptions.ai_model_tier` adalah sumber kebenaran paket; mengubah nilai default 'free'
 * membuat pengguna tampak Pro selama data belum selesai dimuat.
 */
function AITierDisplay() {
  // useState dengan generic `<'free' | 'pro'>`: hanya dua nilai yang boleh. Ekspresi awal: `a && b ? 'pro' : 'free'`.
  // The plan that picks the AI model is subscriptions.ai_model_tier (Edge Function and worker read the same column).
  // tier: paket pengguna; awalnya free (atau pro di mode demo).
  const [tier, setTier] = useState<'free' | 'pro'>(isMockMode() && mockSubscription.ai_model_tier === 'pro' ? 'pro' : 'free');
  // Efek sekali jalan (`[]` di akhir): baca paket setelah tampil. Di mode demo langsung keluar.
  useEffect(() => {
    // Mode demo: tidak membaca server.
    if (isMockMode()) return;
    // IIFE async: fungsi async yang langsung dijalankan `(async () => { ... })()`. Perlu dibungkus karena fungsi efek tidak
    // boleh `async`.
    // Fungsi async yang langsung dipanggil (IIFE).
    (async () => {
      // Ambil pengguna yang login.
      const { data: { user } } = await supabase.auth.getUser();
      // Tanpa pengguna login, biarkan paket bawaan 'free'.
      // Tanpa pengguna, tetap free.
      if (!user) return;
      // Padanan SQL: SELECT ai_model_tier FROM subscriptions WHERE user_id = :uid LIMIT 1; `maybeSingle()` = satu baris
      // atau null. Hanya baris milik pengguna yang lolos RLS. Galat query tidak diperiksa di sini (galat dianggap
      // tidak ada baris, sehingga hasil akhirnya 'free').
      // Baca paket: SELECT ai_model_tier FROM subscriptions WHERE user_id = :uid.
      // Padanan Eloquent: `Subscription::where('user_id', $uid)->value('ai_model_tier')`. Cara lain: periksa `error` dan tampilkan toast. Kalau diubah: karena galat tidak diperiksa, kueri yang gagal membuat paket tampil Gratis walau pengguna Pro (hanya tampilan; batas sebenarnya dijaga di server).
      // SQL: SELECT ai_model_tier FROM subscriptions WHERE user_id = :uid LIMIT 1;
      // Eloquent: Subscription::where('user_id', auth()->id())->value('ai_model_tier');
      // Cara lain yang hasilnya sama: relasi $user->subscription. Kalau .eq dihapus, RLS tetap membatasi ke baris sendiri, tetapi bila ada lebih dari satu baris maybeSingle akan galat.
      const { data: sub } = await supabase.from('subscriptions').select('ai_model_tier').eq('user_id', user.id).maybeSingle();
      // Hanya nilai persis "pro" menjadi pro.
      setTier(sub?.ai_model_tier === 'pro' ? 'pro' : 'free');
    // Fungsi asinkron di dalam useEffect langsung dipanggil, karena useEffect sendiri tidak boleh async.
    })();
  // Dependensi []: baca paket sekali saat komponen tampil.
  }, []);
  
  // Peta gaya per paket. Tipe `Record<string, {...}>` = objek kunci string ke objek bergaya (label, kelas warna Tailwind,
  // dan komponen ikon `icon: any`). Dua entri: free (gembok, abu-abu) dan pro (petir, biru).
  // tierConfig: gaya tampilan per paket.
  const tierConfig: Record<string, { label: string; color: string; bg: string; border: string; badge: string; icon: any }> = {
    // Tampilan untuk paket gratis.
    free: { 
      // nama tampil
      label: 'Gratis', 
      // warna teks
      color: 'text-muted-foreground', 
      // warna latar
      bg: 'bg-black/[3%]', 
      // warna garis
      border: 'border-black/[8%]',
      // gaya lencana
      badge: 'bg-black/[6%] text-muted-foreground border-black/[8%]',
      // ikon gembok
      icon: Lock 
    },
    // Tampilan untuk paket Pro.
    pro: { 
      // nama tampil
      label: 'Pro', 
      // warna teks
      color: 'text-[#0A5BE0]', 
      // warna latar
      bg: 'bg-[#0A5BE0]/5', 
      // warna garis
      border: 'border-[#0A5BE0]/20',
      // gaya lencana
      badge: 'bg-[#0A5BE0]/10 text-[#0A5BE0] border-[#0A5BE0]/20',
      // ikon petir
      icon: Zap 
    },
  };
  
  // Ambil konfigurasi paket aktif; `TierIcon` berawalan huruf besar supaya bisa dipakai sebagai komponen <TierIcon />.
  // config: gaya paket aktif.
  const config = tierConfig[tier];
  // TierIcon: komponen ikon paket (huruf besar agar dikenali JSX).
  const TierIcon = config.icon;
  
  // `PLAN_MODELS[tier]` = `{ models: [...], note: "..." }` untuk paket aktif.
  // currentModels: daftar model dan catatan untuk paket aktif.
  const currentModels = PLAN_MODELS[tier];
  
  // STRUKTUR TAMPILAN: judul "Model AI"; lencana paket (ikon + "Model Gratis/Pro" + tulisan "Aktif"); daftar model (satu
  // kartu per anggota `currentModels.models` lewat `.map((m, i) => ...)`, dengan nomor `i + 1`, nama, deskripsi, dan peran
  // Utama/Cadangan; animasi muncul bertahap lewat `style={{ animation: ... ${i * 0.1}s }}` = tiap kartu tertunda 0,1 detik
  // lebih lama dari sebelumnya); dan kotak catatan kuning berisi `currentModels.note`.
  // Gambar bagian Model AI.
  return (
    // Wadah.
    <div className="space-y-5">
      {/* Judul bagian. */}
      <h2 className="text-lg font-bold flex items-center gap-2">
        {/* Judul bagian Model AI. */}
        <Brain className="h-5 w-5 text-[#0A5BE0]" aria-hidden="true" /> Model AI
      </h2>
      
      {/* Tier Badge */}
      {/* Lencana paket. */}
      <div className={`rounded-2xl border-2 ${config.border} ${config.bg} p-4 flex items-center gap-3`}>
        {/* Kotak ikon. */}
        <div className={`h-10 w-10 rounded-xl grid place-items-center bg-[#0A5BE0]`}>
          {/* Ikon paket. */}
          <TierIcon className={`h-5 w-5 text-white`} />
        </div>
        {/* Teks lencana. */}
        <div>
          {/* Nama paket. */}
          <p className="text-sm font-bold">Model {config.label}</p>
          {/* Penanda Aktif. */}
          <span className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-medium border ${config.badge}`}>
            {/* Lencana paket aktif. */}
            Aktif
          </span>
        </div>
      </div>
      
      {/* Model Distribution */}
      <div>
        {/* Judul daftar model. */}
        <h3 className="text-sm font-semibold flex items-center gap-2 mb-3">
          {/* Judul daftar model, sesuai urutan cadangan: bila yang pertama gagal, dicoba yang berikutnya. */}
          <BarChart3 className="h-4 w-4 text-[#0A5BE0]" /> Model yang dipakai (urutan percobaan)
        </h3>
        {/* Wadah kartu model. */}
        <div className="space-y-3">
          {/* .map menggambar satu kartu per model. */}
          {currentModels.models.map((m, i) => (
            // Kartu model; key = nama model; style animasi muncul bertahap.
            // key unik per model.
            // className: Kelas tampilan.
            // style: Animasi bertahap.
            <div 
              key={m.name}
              className="rounded-xl border-2 border-black/[8%] bg-black/[2%] p-4 hover:border-[#0A5BE0]/30 transition-all"
              style={{ animation: `fadeInUp 0.4s ease-out ${i * 0.1}s both` }}
            >
              {/* Baris kartu. */}
              <div className="flex items-center justify-between">
                {/* Kolom kiri. */}
                <div className="flex items-center gap-3">
                  {/* Nomor urut percobaan. */}
                  <div className="h-8 w-8 rounded-lg bg-[#0A5BE0]/10 text-[#0A5BE0] grid place-items-center text-xs font-bold">
                    {/* Nomor urutan percobaan. */}
                    {i + 1}
                  </div>
                  {/* Teks model. */}
                  <div>
                    {/* Nama model. */}
                    <p className="text-sm font-semibold">{m.name}</p>
                    {/* Deskripsi model. */}
                    <p className="text-xs text-muted-foreground">{m.desc}</p>
                  </div>
                </div>
                {/* Peran model (Utama atau Cadangan). */}
                <span className="text-xs font-semibold text-[#0A5BE0]">{m.role}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
      
      {/* Note */}
      {/* Kotak catatan kuning. */}
      <div className="rounded-xl bg-amber-50 border-2 border-amber-200 p-4 flex items-start gap-3">
        {/* Ikon seru. */}
        {/* Ikon peringatan. */}
        <AlertCircle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
        {/* Kolom teks peringatan. */}
        <div>
          {/* Judul catatan. */}
          <p className="text-sm font-medium text-amber-800">Catatan</p>
          {/* Isi catatan dari data paket. */}
          <p className="text-xs text-amber-700 mt-1">{currentModels.note}</p>
        </div>
      </div>
      
    </div>
  );
}

// Ekspor default selain ekspor bernama `Route`; alasan pastinya tidak tercatat di kode.
export default AutomationSettingsPage;

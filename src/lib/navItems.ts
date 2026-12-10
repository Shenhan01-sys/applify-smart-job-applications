/**
 * ============================================================================
 * navItems.ts : data menu navigasi aplikasi (sidebar desktop, laci ponsel, tab bawah ponsel)
 * ============================================================================
 *
 * PERAN FILE
 * Tempat satu-satunya yang mendefinisikan "menu apa saja yang ada, labelnya apa, dan dikelompokkan bagaimana".
 * Isinya hanya data (objek dan array konstan) ditambah satu fungsi kecil `isActivePath`. Sengaja tanpa impor dan tanpa
 * React: ikon tiap menu dipasangkan di komponen `AppShell` berdasarkan nilai `to`, sehingga file ini bisa dites langsung
 * oleh `node --test` dan label menu tidak tersebar di banyak komponen.
 *
 * POSISI DI ALUR APPLIFY
 * - Satu-satunya pemakai: src/components/app/AppShell.tsx (kerangka halaman setelah login). AppShell membaca
 *   `NAV_GROUPS` dan `NAV_ITEMS` untuk sidebar desktop dan laci ponsel, `MOBILE_TAB_ITEMS` untuk bilah bawah ponsel,
 *   `HELP_NAV_ITEM` untuk tautan Bantuan, dan `isActivePath` untuk menandai menu yang sedang aktif.
 * - Nilai `to` adalah path rute TanStack Router yang file halamannya ada di src/routes/ (misalnya
 *   src/routes/dashboard.tsx untuk "/dashboard").
 * - Tes: tests/bantuan.test.ts memeriksa `PAGE_LABELS` dan `HELP_NAV_ITEM`.
 *
 * ANALOGI LARAVEL / MYSQL
 * Mirip file konfigurasi menu di Laravel (misalnya `config/menu.php`) atau array menu yang dipakai Blade partial
 * `sidebar.blade.php`. `to` setara nama route/URL (`route('jobs')`), `label` setara teks tautannya. Bedanya, di sini
 * validasi rute dilakukan oleh kompiler TypeScript (lihat tipe `NavItem["to"]`), bukan saat runtime.
 *
 * DAFTAR ISI
 * - PAGE_LABELS      : kamus path -> label halaman (dipakai bersama menu dan halaman Bantuan).
 * - HELP_NAV_ITEM    : tautan Bantuan, disimpan terpisah.
 * - NavItem / NavGroup : tipe butir menu dan kelompok menu.
 * - NAV_ITEMS        : menu penuh (daftar datar).
 * - NAV_GROUPS       : menu dikelompokkan (judul + daftar rute).
 * - MOBILE_TAB_ITEMS : lima tujuan pada bilah bawah ponsel.
 * - isActivePath     : menentukan apakah satu menu sedang aktif.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Apa fungsi `as const` pada PAGE_LABELS?"
 *    Jawab: membuat objek jadi baca-saja dan nilainya bertipe literal ("Beranda", bukan sekadar string). Dengan begitu
 *    `PAGE_LABELS["/jobs"]` bertipe persis "Lowongan" dan kunci yang salah ketik langsung ditolak kompiler.
 * 2. "Kenapa `isActivePath` memeriksa `${to}/` juga, bukan hanya kesamaan?"
 *    Jawab: supaya halaman anak (misalnya /jobs/123) tetap menandai menu /jobs sebagai aktif. Tanda `/` di akhir
 *    mencegah salah cocok: /jobsearch tidak dianggap anak dari /jobs.
 * 3. "Kenapa menu Bantuan dan Mode Anonim tidak ada di NAV_ITEMS?"
 *    Jawab: sesuai komentar lama di bawah: peta ikon AppShell belum memuat /bantuan, dan Mode Anonim hanya pratinjau.
 */

/**
 * Daftar menu aplikasi. Label berbahasa Indonesia. Tanpa impor, supaya bisa dites dengan `node --test`;
 * ikon dipasangkan di AppShell berdasarkan `to`.
 *
 * - /profile ada di menu desktop dan ponsel.
 * - Persetujuan ada di bilah bawah ponsel.
 * - Bantuan disimpan di HELP_NAV_ITEM karena peta ikon AppShell dimiliki tim lain dan belum memuat /bantuan.
 * - Mode Anonim tidak ada di menu karena hanya pratinjau.
 * - Sesi LinkedIn tidak ada di menu utama: halamannya dibuka dari Pengaturan ("Lanjutan, opsional").
 * - Langganan dan pembayaran tidak punya menu (lihat appConfig.isBillingEnabled).
 */

/**
 * Kamus path halaman -> label Indonesia. Satu sumber kebenaran supaya menu desktop, tab ponsel, dan halaman Bantuan
 * selalu memakai kata yang sama.
 * `as const` di akhir objek (lihat di bawah) membuat objek baca-saja dengan tipe literal untuk tiap nilai.
 * Kalau diubah: mengganti satu label otomatis mengubahnya di semua menu yang memakai `PAGE_LABELS[...]`, tetapi tes
 * tests/bantuan.test.ts mengunci label "Bantuan" sehingga perlu ikut diperbarui.
 */
/** Kamus label halaman yang dipakai bersama menu desktop, tab ponsel, dan halaman Bantuan. */
export const PAGE_LABELS = {
  "/dashboard": "Beranda", // halaman beranda
  "/jobs": "Lowongan", // halaman lowongan
  "/approvals": "Persetujuan", // halaman persetujuan
  "/applications": "Lamaran", // halaman lamaran
  "/profile": "Profil", // halaman profil
  "/bantuan": "Bantuan", // halaman bantuan
} as const; // as const: nilai dibaca sebagai konstanta

/**
 * Tautan Bantuan. Tipe `{ to: "/bantuan"; label: string }` ditulis tangan: `to` hanya boleh bernilai tepat "/bantuan",
 * `label` diambil dari `PAGE_LABELS` sehingga ikut berubah bila kamus diubah.
 * Kalau diubah: memasukkan Bantuan ke NAV_ITEMS (menggantikan konstanta ini) membutuhkan ikon baru di peta ikon AppShell;
 * tanpa itu tautan Bantuan tidak punya ikon.
 */
/** Tautan halaman Bantuan. Dipasang terpisah sampai AppShell mendapat ikon untuk /bantuan. */
export const HELP_NAV_ITEM: { to: "/bantuan"; label: string } = {
  to: "/bantuan", // tujuan tautan
  label: PAGE_LABELS["/bantuan"], // label dari kamus PAGE_LABELS
};

/**
 * Satu butir menu. `to` adalah "string literal union": hanya path rute yang terdaftar yang boleh dipakai (mirip enum),
 * jadi salah ketik rute langsung ditolak kompiler. Perhatikan "/blind-mode" ada di tipe tetapi tidak dimasukkan ke
 * NAV_ITEMS (Mode Anonim hanya pratinjau). `label` adalah teks yang dilihat pengguna.
 */
export interface NavItem {
  to: "/dashboard" | "/jobs" | "/applications" | "/approvals" | "/profile" | "/automation-settings" | "/skill-radar" | "/blind-mode" | "/green-career" | "/settings"; // alamat halaman yang boleh dipakai
  label: string; // teks menu
}

/**
 * Satu kelompok menu di sidebar: judul kelompok dan daftar `to`-nya. `NavItem["to"]` = "ambil tipe properti `to` dari
 * NavItem"; `readonly ...[]` = array yang tidak boleh diubah. Jadi isi kelompok hanya boleh rute yang sah.
 */
export interface NavGroup {
  title: string; // judul kelompok menu
  items: readonly NavItem["to"][]; // alamat halaman di kelompok ini
}

/**
 * Menu penuh (daftar datar) untuk sidebar desktop dan laci ponsel. Urutan array = urutan tampil. Label lima menu utama
 * diambil dari `PAGE_LABELS`; empat sisanya (Pengaturan Agen, Peta Skill, Karier Hijau, Pengaturan) ditulis langsung.
 * Kalau diubah: menambah baris di sini belum membuat menu tampil; rute itu juga harus ada di `NAV_GROUPS` dan ikonnya di AppShell.
 */
/** Menu penuh: sidebar desktop dan laci ponsel. */
export const NAV_ITEMS: readonly NavItem[] = [
  { to: "/dashboard", label: PAGE_LABELS["/dashboard"] }, // menu beranda
  { to: "/jobs", label: PAGE_LABELS["/jobs"] }, // menu lowongan
  { to: "/applications", label: PAGE_LABELS["/applications"] }, // menu lamaran
  { to: "/approvals", label: PAGE_LABELS["/approvals"] }, // menu persetujuan
  { to: "/profile", label: PAGE_LABELS["/profile"] }, // menu profil
  { to: "/automation-settings", label: "Pengaturan Agen" }, // menu pengaturan agen
  { to: "/skill-radar", label: "Peta Skill" }, // menu peta skill
  { to: "/green-career", label: "Karier Hijau" }, // menu karier hijau
  { to: "/settings", label: "Pengaturan" }, // menu pengaturan
];

/**
 * Menu yang dikelompokkan untuk sidebar: tiga kelompok (Utama; Profil & Karir; Preferensi & Lainnya). AppShell
 * mengulang tiap kelompok, lalu mencari objek menu lengkap tiap rute di `NAV_ITEMS`. Rute yang ada di kelompok tetapi
 * tidak ada di NAV_ITEMS tidak digambar.
 * Kalau diubah: memindah rute antarkelompok hanya mengubah letaknya di sidebar, tidak mengubah rute atau label.
 */
export const NAV_GROUPS: readonly NavGroup[] = [
  { title: "Utama", items: ["/dashboard", "/jobs", "/applications", "/approvals"] }, // kelompok utama
  { title: "Profil & Karir", items: ["/profile", "/skill-radar", "/green-career"] }, // kelompok profil dan karier
  { title: "Preferensi & Lainnya", items: ["/automation-settings", "/settings"] }, // kelompok preferensi dan lainnya
];

/**
 * Bilah bawah ponsel. Persis lima butir karena layout bilahnya dibuat lima kolom di AppShell; menambah atau mengurangi
 * jumlah butir tanpa menyesuaikan layout membuat tab tidak rata.
 */
/** Bilah bawah ponsel: lima tujuan yang paling sering dipakai, semuanya terjangkau satu ketukan. */
export const MOBILE_TAB_ITEMS: readonly NavItem[] = [
  { to: "/dashboard", label: PAGE_LABELS["/dashboard"] }, // tab beranda
  { to: "/jobs", label: PAGE_LABELS["/jobs"] }, // tab lowongan
  { to: "/approvals", label: PAGE_LABELS["/approvals"] }, // tab persetujuan
  { to: "/applications", label: PAGE_LABELS["/applications"] }, // tab lamaran
  { to: "/profile", label: PAGE_LABELS["/profile"] }, // tab profil
];

/**
 * Apakah menu `to` sedang aktif untuk path saat ini?
 * Parameter: `current` path halaman sekarang (mis. "/jobs/123"); `to` path menu (mis. "/jobs"). Kembali: boolean.
 * Aktif bila path sama persis, ATAU path sekarang diawali `${to}/` (anak rutenya). Tanda `/` di akhir mencegah
 * "/jobsearch" dianggap anak dari "/jobs". `startsWith` memeriksa awalan teks.
 * Catatan: `current` diharapkan path saja (tanpa query seperti `?welcome=1`); pemanggil yang bertanggung jawab.
 * Kalau diubah: bila diganti `current === to` saja, menu induk tidak lagi menyala di halaman anak.
 */
/** Halaman aktif, termasuk anak rutenya (misalnya /profile?welcome=1 tetap /profile). */
export const isActivePath = (current: string, to: string): boolean => current === to || current.startsWith(`${to}/`);

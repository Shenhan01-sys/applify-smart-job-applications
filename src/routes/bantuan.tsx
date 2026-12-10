// src/routes/bantuan.tsx : halaman publik "Bantuan Applify" di URL /bantuan.
//
// PERAN FILE
// Halaman statis berisi panduan untuk pengguna: cara kerja lima langkah, cara memasang Ekstensi Browser (paket uji
// zip), glosarium istilah, dan jawaban untuk pertanyaan "kenapa lamaran belum terkirim". Semua teksnya tidak
// ditulis di file ini. Teks diambil dari satu berkas data (src/components/help/helpContent.ts) lewat tiga komponen
// kecil (HelpSteps, HelpGlossary, HelpFaq), jadi file ini hanya mengatur tata letak dan urutan bagian.
//
// ROUTING BERBASIS FILE
// Nama file `bantuan.tsx` otomatis menjadi URL `/bantuan` (plugin TanStackRouterVite menulis daftar rute ke
// src/routeTree.gen.ts). Di Laravel ini setara satu baris Route::get('/bantuan', ...) di routes/web.php yang
// menampilkan satu view Blade statis, hanya saja daftar rutenya dibuat otomatis dari nama file.
//
// POSISI DI ALUR APPLIFY
// Dipanggil dari: menu Bantuan di src/components/app/AppShell.tsx (tautan HELP_NAV_ITEM dari src/lib/navItems.ts),
// dan dari tautan panduan ekstensi `EXTENSION_GUIDE_HREF` ("/bantuan#ekstensi") di src/lib/extensionConnect.ts yang
// dipakai src/components/ExtensionConnectCard.tsx (kartu yang tampil di src/routes/settings.tsx) dan src/routes/jobs.tsx.
// Memanggil: src/components/help/helpContent.ts (isi teks), src/components/help/HelpSteps.tsx,
// HelpGlossary.tsx, HelpFaq.tsx (yang memakai HelpDisclosure.tsx, daftar lipat berbasis elemen <details>), dan
// src/lib/extensionConnect.ts (alamat, nama berkas, label, dan versi paket zip ekstensi).
// Halaman ini publik: tidak ada pemeriksaan login dan tidak dibungkus AppShell, jadi bisa dibuka sebelum masuk akun.
//
// DAFTAR ISI
//   - Route       : objek rute /bantuan (judul tab browser + komponen halaman).
//   - BantuanPage : komponen yang menggambar halaman (empat bagian: cara-kerja, ekstensi, glosarium, faq).
//
// PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
//   T: Kenapa halaman ini tidak meminta login?
//   J: Isinya hanya panduan umum, tanpa data pengguna. Tidak ada `beforeLoad` di rute ini, jadi router tidak
//      memeriksa sesi Supabase. Halaman lain seperti /approvals memakai `beforeLoad` untuk mengalihkan ke /login.
//   T: Dari mana teks panduannya?
//   J: Dari src/components/help/helpContent.ts. Mengubah teks cukup di berkas itu. Halaman ini dijaga tes
//      tests/bantuan.test.ts (jumlah langkah, janji "tidak ada lamaran dikirim sebelum Setujui", teks tanpa em dash
//      dan tanda seru, rute /bantuan publik).
//   T: Tombol "Unduh ekstensi" mengunduh apa?
//   J: Berkas statis /downloads/applify-extension-uat.zip dari folder public/ (nama dan versinya dari konstanta di
//      src/lib/extensionConnect.ts). Atribut `download` pada tag <a> membuat browser menyimpan berkas itu, bukan
//      membukanya.

// createFileRoute = pembuat rute berbasis file TanStack Router. Link = tautan navigasi tanpa memuat ulang seluruh
// halaman (mirip <a href> biasa, tetapi dikelola router, jadi perpindahan halaman terasa instan).
import { createFileRoute, Link } from "@tanstack/react-router";
// lucide-react = pustaka ikon SVG. Tiap ikon adalah komponen React kecil (ArrowLeft untuk tombol kembali, Download
// untuk tombol unduh, dan seterusnya).
import { ArrowLeft, CircleHelp, Download, Puzzle, BookOpen, ListChecks } from "lucide-react";
// Konten teks halaman Bantuan: objek HELP_EXTENSION (judul dan paragraf bagian ekstensi), daftar langkah pasang
// ekstensi (HELP_EXTENSION_STEPS), dan daftar catatan penting (HELP_EXTENSION_NOTES).
import { HELP_EXTENSION, HELP_EXTENSION_NOTES, HELP_EXTENSION_STEPS } from "@/components/help/helpContent";
// Konstanta paket zip ekstensi: alamat unduhan (HREF), nama berkas, label tombol, dan nomor versi uji. Semuanya
// dipusatkan di extensionConnect.ts supaya halaman Bantuan, kartu ekstensi, dan tes memakai nilai yang sama.
import {
  // Nama berkas zip saat diunduh.
  EXTENSION_DOWNLOAD_FILENAME,
  // Alamat unduhan.
  EXTENSION_DOWNLOAD_HREF,
  // Teks tombol unduh.
  EXTENSION_DOWNLOAD_LABEL,
  // Nomor versi ekstensi.
  EXTENSION_DOWNLOAD_VERSION,
// Semuanya dari src/lib/extensionConnect.
} from "@/lib/extensionConnect";
// Tiga komponen anak. Masing-masing membaca daftar dari helpContent.ts: HelpSteps = daftar bernomor lima langkah,
// HelpGlossary = glosarium istilah (daftar lipat), HelpFaq = tanya jawab (daftar lipat).
import { HelpSteps } from "@/components/help/HelpSteps";
// Komponen daftar istilah.
import { HelpGlossary } from "@/components/help/HelpGlossary";
// Komponen HelpFaq menampilkan tanya jawab (daftar lipat) dari helpContent.ts.
import { HelpFaq } from "@/components/help/HelpFaq";

// Route : definisi rute /bantuan.
//
// Opsi yang dipakai:
//   - head      : fungsi yang mengembalikan judul tab browser ("Bantuan - Applify"). Properti `meta` berisi
//                 daftar tag <meta>/<title> yang dipasang router ke <head> halaman.
//   - component : BantuanPage, fungsi yang menggambar halaman.
// Tidak ada `beforeLoad` dan tidak ada `validateSearch`, jadi halaman tidak memeriksa sesi dan tidak membaca
// query string. Bagian `#ekstensi` pada URL (hash) hanya dipakai browser untuk menggulir ke elemen ber-id ekstensi.
//
// Kalau diubah: menambah `beforeLoad` yang melempar redirect ke /login akan membuat halaman ini wajib login,
// sehingga pengunjung yang belum masuk akan dilempar ke /login saat membuka /bantuan.
// Halaman publik: tanpa beforeLoad dan tanpa AppShell, supaya bisa dibuka sebelum masuk akun.
export const Route = createFileRoute("/bantuan")({
  // Judul tab peramban untuk halaman ini.
  head: () => ({ meta: [{ title: "Bantuan - Applify" }] }),
  // Komponen yang digambar untuk rute /bantuan.
  component: BantuanPage,
});

// BantuanPage : komponen halaman Bantuan.
//
// Parameter: tidak ada (halaman tanpa props; semua isi dari konstanta modul).
// Nilai kembali: elemen JSX satu halaman penuh (di dalam <main> berlebar maksimum max-w-2xl dan di tengah layar).
// Efek samping: tidak ada. Tidak ada state, tidak ada hook, tidak ada panggilan jaringan; komponen ini murni
// fungsi dari data statis ke tampilan.
//
// Susunan tampilan, dari atas ke bawah (komentar JSX tidak boleh ditaruh di antara tag, jadi dijelaskan di sini):
//   1. Tautan "Kembali ke beranda" (ke "/").
//   2. Judul H1 dan satu kalimat pengantar.
//   3. Bagian id="cara-kerja": lima langkah (komponen HelpSteps).
//   4. Bagian id="ekstensi": tiga paragraf pengantar, lalu daftar bernomor langkah pasang. Setiap langkah punya
//      `step.link` opsional: "download" menampilkan tombol unduh zip + versinya, "settings" menampilkan tautan ke
//      /settings#ekstensi. Lalu daftar catatan penting.
//   5. Bagian id="glosarium" (HelpGlossary) dan id="faq" (HelpFaq).
//   6. Kalimat penutup yang mengarahkan kendala lain ke kolom kendala formulir UAT.
// Atribut `id` pada tiap <section> adalah jangkar (anchor): URL /bantuan#ekstensi menggulirkan halaman ke bagian
// ekstensi. `data-testid` dipakai tes otomatis untuk menemukan elemen, tidak berpengaruh ke tampilan.
// Class seperti `mt-8` atau `text-sm` adalah utilitas Tailwind CSS (mt-8 = margin-top 2rem, text-sm = font kecil).
//
// Kalau diubah: menukar urutan <section> mengubah urutan bagian di layar. Mengganti `id` bagian "ekstensi"
// memutus tautan /bantuan#ekstensi dari kartu ekstensi dan halaman lowongan.
function BantuanPage() {
    // Pada JSX di bawah: `{HELP_EXTENSION_STEPS.map((step) => (<li key=...>...</li>))}` mengubah setiap elemen daftar
    // menjadi satu <li>. `key` wajib unik antar saudara supaya React tahu elemen mana yang berubah saat daftar
    // digambar ulang. `{step.link === "download" && (...)}` adalah pola "tampilkan bagian ini hanya bila kondisi
    // benar": bila false, ekspresi bernilai false dan React tidak menggambar apa pun.
  return (
    // Pembungkus halaman: latar tema dan jarak tepi.
    <div className="app-ui min-h-screen bg-background px-4 py-10">
      {/* Kolom isi selebar maksimal `max-w-2xl`, diletakkan di tengah. */}
      <main className="mx-auto w-full max-w-2xl">
        {/* Tautan kembali ke beranda ("/"). */}
        <Link to="/" className="inline-flex min-h-11 items-center gap-1.5 text-sm text-primary hover:underline">
          {/* Ikon panah dan teks tautan kembali. */}
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Kembali ke beranda
        </Link>

        {/* Judul halaman. */}
        <h1 className="mt-4 text-3xl font-bold">Bantuan Applify</h1>
        {/* Kalimat pengantar. */}
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {/* Pengantar halaman; halaman ini publik, tanpa wajib login. */}
          Halaman ini menjelaskan alur lamaran dan istilah yang muncul di aplikasi. Bisa dibuka sebelum atau sesudah masuk akun.
        </p>

        {/* Bagian "cara kerja"; `id` menjadi jangkar untuk URL /bantuan#cara-kerja. */}
        <section id="cara-kerja" className="mt-8">
          {/* Judul bagian dengan ikon. */}
          <h2 className="flex items-center gap-2 text-lg font-bold">
            {/* Judul bagian cara kerja. */}
            <ListChecks className="h-5 w-5 text-primary" aria-hidden="true" /> Cara kerja lima langkah
          </h2>
          {/* Komponen daftar lima langkah (isi dari helpContent.ts). */}
          <HelpSteps />
        </section>

        {/* Bagian "ekstensi"; `id="ekstensi"` adalah jangkar yang dituju tautan /bantuan#ekstensi dari halaman lain. */}
        <section id="ekstensi" className="mt-8">
          {/* Judul bagian ekstensi diambil dari data konten. */}
          <h2 className="flex items-center gap-2 text-lg font-bold">
            {/* Judul bagian ekstensi, teksnya dari data bantuan. */}
            <Puzzle className="h-5 w-5 text-primary" aria-hidden="true" /> {HELP_EXTENSION.title}
          </h2>
          {/* Tiga paragraf pengantar ekstensi. */}
          <div className="mt-3 space-y-2 text-sm leading-relaxed text-foreground/90">
            {/* Paragraf pengantar. */}
            <p>{HELP_EXTENSION.intro}</p>
            {/* Paragraf cara memakai. */}
            <p>{HELP_EXTENSION.use}</p>
            {/* Paragraf cara menghentikan. */}
            <p>{HELP_EXTENSION.stop}</p>
          </div>

          {/* Judul subbagian cara pasang. */}
          <h3 className="mt-5 text-base font-bold">{HELP_EXTENSION.installTitle}</h3>
          {/* Kalimat pengantar cara pasang. */}
          <p className="mt-1.5 text-sm leading-relaxed text-foreground/90">{HELP_EXTENSION.installIntro}</p>
          {/* Daftar bernomor langkah pasang; `data-testid` dipakai tes otomatis. */}
          <ol data-testid="help-extension-steps" className="mt-3 list-decimal space-y-3 pl-5 text-sm leading-relaxed text-foreground/90">
            {/*
              Satu <li> untuk tiap langkah dalam data (`map` mengubah larik data menjadi larik elemen JSX).
              Cara lain yang hasilnya sama: `for ... of` dengan `push` ke larik lalu dirender; `map` lebih ringkas karena langsung menghasilkan larik hasil.
              Kalau diubah: bila `key` dihapus React memberi peringatan dan bisa salah mengenali elemen saat daftar berubah.
            */}
            {HELP_EXTENSION_STEPS.map((step) => (
              // Item daftar; `key` unik agar React melacak elemennya.
              <li key={step.title}>
                {/* Judul dan rincian satu langkah pemasangan. */}
                <span className="font-semibold">{step.title}.</span> {step.detail}
                {/*
                  Langkah ini menyediakan tombol unduh zip bila tipe tautannya "download".
                  Cara lain yang hasilnya sama: ternary `step.link === "download" ? (<span>...</span>) : null`; `&&` lebih ringkas bila tidak ada cabang lain.
                  Kalau diubah: operator sama-dengan ketat dibalik menjadi operator tidak-sama-dengan membuat tombol unduh muncul di langkah yang salah.
                */}
                {step.link === "download" && (
                  // Baris tombol unduh dan keterangan versi.
                  <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    {/* Tautan unduhan: `href` menunjuk berkas zip statis dan atribut `download` membuat peramban menyimpan berkas, bukan membukanya. */}
                    {/* href: Alamat berkas zip. */}
                    {/* download: Atribut download membuat browser mengunduh, bukan membuka. */}
                    {/* data-testid: Penanda untuk tes. */}
                    {/* className: Kelas tampilan. */}
                    <a
                      href={EXTENSION_DOWNLOAD_HREF}
                      download={EXTENSION_DOWNLOAD_FILENAME}
                      data-testid="help-extension-download"
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90"
                    >
                      {/* Ikon dan teks unduh. */}
                      <Download className="h-4 w-4" aria-hidden="true" /> {EXTENSION_DOWNLOAD_LABEL}
                    </a>
                    {/* Keterangan nomor versi paket uji. */}
                    <span className="text-xs text-muted-foreground">Versi uji {EXTENSION_DOWNLOAD_VERSION}</span>
                  </span>
                )}
                {/* Langkah ini menautkan ke Pengaturan bila tipe tautannya "settings". */}
                {step.link === "settings" && (
                  // Fragment kosong <>: pembungkus tanpa elemen HTML tambahan.
                  // Fragment: potongan kalimat tambahan.
                  <>
                    {/* Spasi. */}
                    {" "}
                    {/* Pengantar tautan. */}
                    Langsung ke{" "}
                    {/* Tautan ke /settings#ekstensi (kartu ekstensi di halaman Pengaturan). */}
                    {/* Tautan ke Pengaturan, langsung ke bagian ekstensi. */}
                    <Link to="/settings" hash="ekstensi" className="text-primary underline underline-offset-2">
                      {/* Teks tautan. */}
                      bagian Ekstensi Browser di Pengaturan
                    </Link>
                    .
                  </>
                )}
              </li>
            ))}
          </ol>

          {/* Judul subbagian catatan penting. */}
          <h3 className="mt-5 text-base font-bold">{HELP_EXTENSION.notesTitle}</h3>
          {/* Daftar bulat catatan penting. */}
          <ul data-testid="help-extension-notes" className="mt-2 list-disc space-y-2 pl-5 text-sm leading-relaxed text-foreground/90">
            {/* Satu <li> untuk tiap catatan. */}
            {HELP_EXTENSION_NOTES.map((note) => (
              // Item catatan; `key` memakai teks catatan itu sendiri.
              <li key={note}>{note}</li>
            ))}
          </ul>
        </section>

        {/* Bagian glosarium; `id="glosarium"` jangkar untuk /bantuan#glosarium. */}
        <section id="glosarium" className="mt-8">
          {/* Judul bagian glosarium. */}
          <h2 className="flex items-center gap-2 text-lg font-bold">
            {/* Judul glosarium. */}
            <BookOpen className="h-5 w-5 text-primary" aria-hidden="true" /> Glosarium singkat
          </h2>
          {/* Komponen glosarium (daftar lipat istilah). */}
          <HelpGlossary />
        </section>

        {/* Bagian tanya jawab; `id="faq"` jangkar untuk /bantuan#faq. */}
        <section id="faq" className="mt-8">
          {/* Judul bagian tanya jawab. */}
          <h2 className="flex items-center gap-2 text-lg font-bold">
            {/* Judul bagian penyebab lamaran belum terkirim. */}
            <CircleHelp className="h-5 w-5 text-primary" aria-hidden="true" /> Kenapa lamaran belum terkirim
          </h2>
          {/* Komponen tanya jawab (daftar lipat). */}
          <HelpFaq />
        </section>

        {/* Kalimat penutup yang mengarahkan kendala lain ke formulir UAT. */}
        <p className="mt-8 text-sm text-muted-foreground">
          {/* Cara melapor bila ada kendala saat uji coba. */}
          Butuh bantuan lain? Tulis kendala yang kamu temui di kolom kendala formulir UAT. Peneliti membacanya tanpa data diri.
        </p>
      </main>
    </div>
  );
}

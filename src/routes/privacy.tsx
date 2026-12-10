// src/routes/privacy.tsx : halaman publik "Kebijakan Privasi" di URL /privacy.
//
// PERAN FILE
// Menampilkan kebijakan privasi Applify: data apa yang dikumpulkan, di mana disimpan, siapa yang memprosesnya, dan
// cara meminta data dihapus. File ini hanya TAMPILAN. Seluruh teksnya ada di src/lib/privacyContent.ts (konstanta
// PRIVACY_INTRO, PRIVACY_SECTIONS, PRIVACY_UPDATED), sehingga teks bisa dites tanpa membuka browser dan komentar di
// privacyContent.ts mencatat kode mana yang membuktikan tiap pernyataan.
//
// ROUTING BERBASIS FILE
// Nama file `privacy.tsx` otomatis menjadi URL `/privacy` (daftar rute ditulis otomatis plugin TanStackRouterVite ke
// src/routeTree.gen.ts). Analogi Laravel: Route::get('/privacy', ...) yang mengembalikan satu view Blade, dengan
// @foreach atas array bagian kebijakan.
//
// POSISI DI ALUR APPLIFY
// Dipanggil dari tautan "Kebijakan Privasi" di src/routes/index.tsx (footer beranda), src/routes/login.tsx (di bawah
// tombol masuk), src/routes/waitinglist.tsx, src/routes/settings.tsx, dan src/routes/terms.tsx. Alasan halaman ini
// publik: tautan kebijakan privasi diperlukan pada layar persetujuan Google OAuth dan harus bisa dibuka tanpa login.
// Memanggil: src/lib/privacyContent.ts (isi) dan menaut balik ke "/" dan "/terms".
//
// DAFTAR ISI
//   - Route       : objek rute /privacy (judul tab + komponen). Tanpa beforeLoad (tanpa cek login).
//   - PrivacyPage : komponen yang menggambar judul, pengantar, lalu satu <section> per bagian kebijakan.
//
// PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
//   T: Kenapa isi kebijakan tidak ditulis langsung di komponen?
//   J: Dipisah ke privacyContent.ts supaya bisa dites dengan `node --test` tanpa DOM dan supaya halaman /terms bisa
//      memakai konstanta yang sama (misalnya RESEARCHER_EMAIL). Tes tests/privacyPage.test.ts memeriksa rute publik,
//      kontak peneliti, dan kelengkapan penyedia model AI yang disebut.
//   T: Bagaimana React tahu daftar mana yang tampil?
//   J: Tiap bagian (`PrivacySection`) boleh punya `items` (butir berpoin) dan/atau `paragraphs` (paragraf). Komponen
//      menggambar yang ada saja: `s.items && (...)` hanya tampil bila `items` terisi, `s.paragraphs?.map(...)` hanya
//      berjalan bila `paragraphs` ada (tanda `?.` = optional chaining, aman bila nilainya undefined).
//   T: Apakah halaman ini dokumen hukum?
//   J: Tidak. Pengantar di privacyContent.ts menyatakan halaman ditulis apa adanya dan belum ditinjau pengacara.

// createFileRoute = pembuat rute berbasis file TanStack Router. Link = tautan navigasi router (tanpa memuat ulang).
import { createFileRoute, Link } from "@tanstack/react-router";
// ArrowLeft = ikon panah kiri dari lucide-react (pustaka ikon SVG; tiap ikon adalah komponen React).
import { ArrowLeft } from "lucide-react";
// PRIVACY_INTRO = paragraf pengantar, PRIVACY_SECTIONS = array bagian kebijakan (id, title, items?, paragraphs?),
// PRIVACY_UPDATED = tanggal pembaruan terakhir (string). Semuanya konstanta teks, bukan data dari database.
import { PRIVACY_INTRO, PRIVACY_SECTIONS, PRIVACY_UPDATED } from "@/lib/privacyContent";

// Route : definisi rute /privacy.
//
// Opsi: `head` = judul tab browser "Kebijakan Privasi — Applify"; `component` = PrivacyPage.
// Tidak ada `beforeLoad` (tidak ada pemeriksaan login) dan tidak ada `validateSearch`.
//
// Kalau diubah: menambah `beforeLoad` yang mengalihkan ke /login akan membuat tautan kebijakan privasi di layar
// persetujuan Google OAuth tidak bisa dibuka oleh orang yang belum masuk, yang melanggar tujuan halaman ini.
// Halaman publik: tanpa beforeLoad dan tanpa AppShell, sehingga bisa dibuka tanpa login
// (dibutuhkan untuk tautan kebijakan privasi di layar persetujuan Google OAuth).
export const Route = createFileRoute("/privacy")({
  // Judul tab peramban untuk halaman ini.
  head: () => ({ meta: [{ title: "Kebijakan Privasi — Applify" }] }),
  // Komponen yang digambar untuk rute /privacy (halaman publik).
  component: PrivacyPage,
});

// PrivacyPage : komponen halaman Kebijakan Privasi.
//
// Parameter: tidak ada. Nilai kembali: elemen JSX. Efek samping: tidak ada (tanpa state, hook, atau panggilan jaringan).
//
// Susunan tampilan:
//   1. Tautan "Kembali ke beranda" (ke "/").
//   2. Judul H1, baris "Terakhir diperbarui: ..." (dari PRIVACY_UPDATED), dan paragraf pengantar (PRIVACY_INTRO).
//   3. `PRIVACY_SECTIONS.map((s) => <section ...>)`: satu <section> per bagian. `key={s.id}` = kunci unik untuk
//      React; `id={s.id}` memberi jangkar URL (mis. /privacy#data-dikumpulkan menggulir ke bagian itu).
//      Di dalam bagian: `s.items` menjadi daftar <ul><li>, `s.paragraphs` menjadi deretan <p>.
//   4. Kalimat penutup yang menaut ke /terms ("Ketentuan & Privasi"). `{" "}` menyisipkan spasi eksplisit karena JSX
//      membuang spasi di ujung baris, dan `&amp;` adalah karakter & yang ditulis aman dalam JSX.
//
// Kalau diubah: mengganti `key={d}` pada butir dengan nilai yang tidak unik (butir kembar) menimbulkan peringatan
// React. Mengganti urutan array PRIVACY_SECTIONS mengubah urutan bagian di layar, tanpa menyentuh komponen ini.
function PrivacyPage() {
  // Komponen statis: hanya mengembalikan tampilan.
  return (
    // Pembungkus halaman: latar tema dan jarak tepi.
    <div className="app-ui min-h-screen bg-background px-4 py-10">
      {/* Kolom isi selebar maksimal `max-w-2xl`, ditengahkan. */}
      <main className="mx-auto w-full max-w-2xl">
        {/* Tautan kembali ke beranda. */}
        <Link to="/" className="inline-flex min-h-11 items-center gap-1.5 text-sm text-primary hover:underline">
          {/* Ikon panah dan teks tautan. */}
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Kembali ke beranda
        </Link>
        {/* Judul halaman. */}
        <h1 className="mt-4 text-3xl font-bold">Kebijakan Privasi</h1>
        {/* Tanggal pembaruan terakhir dari konstanta teks. */}
        <p className="mt-2 text-sm text-muted-foreground">Terakhir diperbarui: {PRIVACY_UPDATED}</p>
        {/* Paragraf pengantar dari konstanta teks. */}
        <p className="mt-4 text-sm leading-relaxed text-foreground/90">{PRIVACY_INTRO}</p>

        {/*
          Satu <section> untuk tiap bagian kebijakan di `PRIVACY_SECTIONS` (`map` mengubah larik data menjadi larik elemen JSX).
          Cara lain yang hasilnya sama: `for ... of` dengan `push` ke larik lalu dirender; `map` lebih ringkas karena langsung menghasilkan larik hasil.
          Kalau diubah: bila `key` dihapus React memberi peringatan dan bisa salah mengenali elemen saat daftar berubah.
        */}
        {PRIVACY_SECTIONS.map((s) => (
          // Bagian kebijakan; `id` menjadi jangkar URL, misalnya /privacy#data-dikumpulkan.
          <section key={s.id} id={s.id} className="mt-8">
            {/* Judul bagian. */}
            <h2 className="text-lg font-bold">{s.title}</h2>
            {/* Isi bagian. */}
            <div className="mt-2 space-y-3 text-sm leading-relaxed text-foreground/90">
              {/* Daftar butir hanya bila bagian punya `items`. */}
              {s.items && (
                // Daftar bulat.
                <ul className="list-disc space-y-1.5 pl-5">
                  {/* Satu <li> untuk tiap butir; `key` memakai teks butir. */}
                  {s.items.map((d) => <li key={d}>{d}</li>)}
                </ul>
              )}
              {/* Paragraf hanya bila bagian punya `paragraphs` (`?.` aman bila undefined). */}
              {s.paragraphs?.map((p) => <p key={p}>{p}</p>)}
            </div>
          </section>
        ))}

        {/* Kalimat penutup dengan tautan ke /terms. */}
        <p className="mt-8 text-sm text-muted-foreground">
          {/* Kalimat penunjuk ke halaman ketentuan. */}
          Ringkasan lain dan kontak peneliti ada di halaman{" "}
          {/* Tautan internal. */}
          <Link to="/terms" className="text-primary underline underline-offset-2">Ketentuan &amp; Privasi</Link>.
        </p>
      </main>
    </div>
  );
}

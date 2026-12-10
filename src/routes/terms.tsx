/**
 * src/routes/terms.tsx : halaman publik "Ketentuan & Privasi" (ringkasan) di URL /terms.
 *
 * PERAN FILE
 * Ringkasan singkat ketentuan pemakaian untuk peserta uji coba skripsi: untuk apa Applify dipakai sekarang, data apa
 * yang disimpan, siapa yang menerima data, bagaimana data dipakai untuk penelitian, hal yang perlu diketahui tentang
 * agen, dan kontak peneliti. Berbeda dari /privacy (src/routes/privacy.tsx) yang lengkap dan teksnya ada di
 * src/lib/privacyContent.ts, halaman ini menyimpan teks ringkasnya sendiri di dua array di file ini (DATA_STORED dan
 * SHARED_WITH) plus paragraf yang ditulis langsung di JSX.
 *
 * ROUTING BERBASIS FILE
 * Nama file `terms.tsx` otomatis menjadi URL `/terms` (daftar rute ditulis otomatis plugin TanStackRouterVite ke
 * src/routeTree.gen.ts). Analogi Laravel: Route::get('/terms', ...) yang mengembalikan satu view Blade statis.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil dari tautan "Ketentuan" di src/routes/index.tsx (footer beranda), "Ketentuan Layanan" di
 * src/routes/login.tsx, "Baca Ketentuan dan Privasi" di src/routes/waitinglist.tsx, tombol di src/routes/settings.tsx,
 * dan dari src/routes/privacy.tsx. Memanggil: src/lib/privacyContent.ts (hanya konstanta RESEARCHER_EMAIL) dan
 * menaut ke "/" dan "/privacy". Halaman publik: tanpa cek login dan tanpa AppShell.
 *
 * DAFTAR ISI
 *   - Route       : objek rute /terms (judul tab + komponen).
 *   - DATA_STORED : daftar jenis data yang disimpan (tampil sebagai butir).
 *   - SHARED_WITH : daftar pihak ketiga yang menerima data.
 *   - Section     : komponen kerangka untuk satu bagian (judul + isi).
 *   - TermsPage   : komponen halaman penuh.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Dari mana Anda tahu daftar data dan pihak ketiga di halaman ini benar?
 *   J: Komentar lama di bawah menyebut isi halaman diperiksa terhadap skema database (database/schema.sql), fungsi
 *      draf AI (supabase/functions/generate-application), dan fitur yang benar-benar ada. Tes
 *      tests/privacyPage.test.ts memeriksa daftar penyedia AI di halaman ini sama dengan yang dipanggil kode.
 *   T: Apa beda halaman ini dengan /privacy?
 *   J: /terms ringkasan untuk peserta uji (singkat, bahasa sederhana). /privacy rinci per bagian dengan tautan
 *      jangkar (#id) dan teksnya dikelola di privacyContent.ts.
 *   T: Kenapa email peneliti tidak diketik di sini?
 *   J: Memakai konstanta RESEARCHER_EMAIL dari privacyContent.ts supaya dua halaman (terms dan privacy) selalu
 *      menampilkan alamat yang sama dan hanya perlu diubah di satu tempat. Tes memastikan keduanya sama.
 */

// createFileRoute = pembuat rute berbasis file TanStack Router. Link = tautan navigasi router (tanpa memuat ulang).
import { createFileRoute, Link } from "@tanstack/react-router";
// ArrowLeft = ikon panah kiri dari lucide-react (pustaka ikon SVG; tiap ikon adalah komponen React).
import { ArrowLeft } from "lucide-react";
// RESEARCHER_EMAIL = konstanta string alamat email peneliti, dipakai bersama halaman /privacy (satu sumber kebenaran).
import { RESEARCHER_EMAIL } from "@/lib/privacyContent";

/**
 * Route : definisi rute /terms.
 *
 * Opsi: `head` = judul tab "Ketentuan & Privasi — Applify"; `component` = TermsPage. Tidak ada `beforeLoad`
 * (tanpa cek login) dan tidak ada `validateSearch`.
 *
 * Kalau diubah: menambah `beforeLoad` pengalih ke /login membuat tautan "Ketentuan Layanan" di layar login tidak bisa
 * dibaca sebelum masuk akun.
 */
export const Route = createFileRoute("/terms")({
  // Judul tab peramban untuk halaman ini.
  head: () => ({ meta: [{ title: "Ketentuan & Privasi — Applify" }] }),
  // Komponen yang digambar untuk rute /terms (halaman publik).
  component: TermsPage,
});

/**
 * DATA_STORED : butir-butir jenis data yang disimpan Applify, ditampilkan di bagian "Data apa yang disimpan".
 *
 * Tipe: array string (satu string = satu butir). Dipakai di TermsPage lewat `DATA_STORED.map((d) => <li key={d}>)`.
 * Efek samping: tidak ada. Setiap butir diklaim cocok dengan skema database dan fitur yang ada (lihat komentar lama
 * di bawah). Tidak ada nilai rahasia; hanya deskripsi kategori data.
 *
 * Kalau diubah: menambah atau menghapus string langsung mengubah daftar di layar. `key={d}` memakai isi teks sebagai
 * kunci, jadi dua butir dengan teks sama akan menghasilkan peringatan React (kunci kembar).
 */
// Isi halaman ini harus tetap sama dengan perilaku kode. Setiap pernyataan diperiksa terhadap skema database
// (database/schema.sql), fungsi draf AI (supabase/functions/generate-application), dan fitur yang benar-benar ada.
// Kontak peneliti memakai email dukungan yang juga tampil di layar persetujuan Google (keputusan Hans, 21 November 2026).
// Butir data yang disimpan, ditampilkan sebagai daftar.
const DATA_STORED = [
  // Butir 1: data akun (login dikelola Supabase Auth, setara tabel users bawaan Laravel).
  "Akun: email dan identitas login (dikelola Supabase Auth). Bila kamu masuk dengan Google, Google memberi tahu Applify email dan namamu.",
  // Butir 2: data profil.
  "Profil: nama, jabatan, lokasi, nomor telepon, tautan LinkedIn dan portofolio, pengalaman kerja, pendidikan, sertifikasi, proyek, pencapaian, dan skill yang kamu isi.",
  // Butir 3: lowongan, draf, status, dan persetujuan.
  "Lowongan dan lamaran: lowongan yang kamu simpan, draf surat lamaran dan CV hasil AI, status lamaran, serta riwayat persetujuan.",
  // Butir 4: pengaturan agen.
  "Pengaturan agen: data pribadi untuk mengisi formulir lamaran, kriteria pencarian, dan preferensi kerja yang kamu isi sendiri.",
  // Butir 5: antrean kerja agen.
  "Antrean dan catatan kerja agen: tugas yang kamu serahkan ke agen dan jejak hasilnya.",
  // Butir 6: asesmen Green Career.
  "Asesmen Green Career: jawaban yang kamu tulis dan hasil penilaiannya.",
  // Butir 7: sesi akun pihak ketiga, disimpan terenkripsi.
  "Sesi LinkedIn atau Gmail, hanya bila kamu sendiri menghubungkannya. Sesi disimpan terenkripsi di server.",
];

/**
 * SHARED_WITH : butir-butir pihak yang menerima data pengguna (Supabase, penyedia model AI, Langfuse, Google,
 * Telegram), ditampilkan di bagian "Siapa yang menerima data".
 *
 * Tipe: array string. Penyedia model AI yang disebut (Google Gemini, Anthropic Claude, Numes, OpenRouter, Groq) dijaga
 * tes tests/privacyPage.test.ts agar tetap cocok dengan penyedia yang dipanggil di kode.
 * Catatan: butir Telegram menyatakan pemberitahuan terkirim ke satu chat milik pengelola, bukan ke akun pengguna, dan
 * hanya bila Telegram diatur di server.
 *
 * Kalau diubah: bila penyedia AI baru dipakai di kode tetapi tidak ditambahkan di sini, tes tersebut gagal.
 */
// Butir pihak penerima data, ditampilkan sebagai daftar.
const SHARED_WITH = [
  // Penerima 1: Supabase (database dan login).
  "Supabase menyimpan database dan mengelola akun login.",
  // Penerima 2: penyedia model AI.
  "Penyedia model AI (Google Gemini, Anthropic Claude, Numes, OpenRouter, dan Groq) menerima bagian profil dan deskripsi lowongan yang diperlukan untuk menulis draf lamaran atau menilai asesmen. Jangan menulis data yang tidak ingin kamu bagikan ke penyedia tersebut.",
  // Penerima 3: Langfuse, alat pemantau panggilan AI.
  "Langfuse (pemantauan panggilan AI) menerima catatan prompt dan keluaran AI dari backend untuk memantau keandalan sistem.",
  // Penerima 4: Google.
  "Google, bila kamu memilih masuk dengan Google atau menghubungkan Gmail.",
  // Penerima 5: Telegram untuk pemberitahuan ke pengelola.
  "Telegram: saat status lamaran berubah, server dapat mengirim pemberitahuan berisi judul lowongan dan nama perusahaan ke satu chat Telegram milik pengelola aplikasi, bukan ke akunmu. Ini hanya terjadi bila Telegram diatur di server.",
];

/**
 * Section : komponen kerangka satu bagian halaman (judul H2 + isi).
 *
 * Props (destructuring dari objek argumen):
 *   - title    : string, judul bagian.
 *   - children : isi bagian. `React.ReactNode` = tipe apa pun yang boleh ditaruh di dalam JSX (teks, elemen, daftar).
 * Nilai kembali: elemen <section> berisi <h2> dan <div> pembungkus isi dengan jarak antar-elemen seragam
 * (kelas `space-y-3`). Tanpa state dan tanpa efek samping.
 *
 * Kalau diubah: mengganti `<h2>` ke `<h3>` mengubah hierarki judul untuk pembaca layar (halaman ini punya satu H1).
 */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  // Mengembalikan JSX satu bagian.
  return (
    // Pembungkus bagian dengan jarak atas.
    <section className="mt-8">
      {/* Judul bagian. */}
      <h2 className="text-lg font-bold">{title}</h2>
      {/* Isi bagian (anak komponen). */}
      <div className="mt-2 space-y-3 text-sm leading-relaxed text-foreground/90">{children}</div>
    </section>
  );
}

/**
 * TermsPage : komponen halaman /terms.
 *
 * Parameter: tidak ada. Nilai kembali: elemen JSX. Efek samping: tidak ada.
 *
 * Susunan tampilan (JSX tidak boleh diberi komentar di antara tag, jadi diuraikan di sini):
 *   1. Tautan "Kembali ke beranda", H1 "Ketentuan & Privasi", dan satu kalimat yang menyatakan halaman ini bukan
 *      dokumen hukum yang sudah ditinjau pengacara.
 *   2. Enam <Section>: tujuan pemakaian (aplikasi sedang diuji sebagai bagian penelitian skripsi di Prodi Sistem
 *      Informasi UKDW), data yang disimpan (DATA_STORED), penerima data (SHARED_WITH), data untuk penelitian,
 *      hal tentang agen (draf ditulis AI dan bisa salah, tidak ada lamaran terkirim sebelum disetujui di halaman
 *      Persetujuan, kuota draf dihitung per bulan), dan kontak peneliti.
 *   3. Kontak peneliti: `href={`mailto:${RESEARCHER_EMAIL}`}` memakai template literal untuk membuat tautan email.
 *      Tautan terakhir menaut ke /privacy.
 *
 * Kalau diubah: kalimat "Tidak ada lamaran yang dikirim sebelum kamu menyetujuinya" adalah janji produk. Menghapusnya
 * dari halaman tidak mengubah perilaku sistem; yang menjamin janji itu adalah alur persetujuan di backend dan
 * halaman /approvals (lihat src/routes/approvals.tsx).
 */
function TermsPage() {
  // Komponen mengembalikan JSX statis; tidak ada state dan tidak ada panggilan server.
  return (
    // Pembungkus halaman: latar tema dan jarak tepi.
    <div className="app-ui min-h-screen bg-background px-4 py-10">
      {/* Kolom isi selebar maksimal `max-w-2xl`, ditengahkan. */}
      <main className="mx-auto w-full max-w-2xl">
        {/* Tautan kembali ke beranda. */}
        <Link to="/" className="inline-flex min-h-11 items-center gap-1.5 text-sm text-primary hover:underline">
          {/* Ikon panah dan teks tautan kembali. */}
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Kembali ke beranda
        </Link>
        {/* Judul halaman. */}
        <h1 className="mt-4 text-3xl font-bold">Ketentuan &amp; Privasi</h1>
        {/* Catatan bahwa halaman ini ringkasan dan bukan dokumen hukum. */}
        <p className="mt-2 text-sm text-muted-foreground">
          {/* Pengakuan bahwa ini bukan dokumen hukum resmi. */}
          Ringkasan singkat, ditulis apa adanya. Halaman ini bukan dokumen hukum yang sudah ditinjau pengacara.
        </p>

        {/* Bagian tujuan penggunaan aplikasi. */}
        <Section title="Untuk apa Applify dipakai sekarang">
          {/* Paragraf status aplikasi sebagai bahan skripsi. */}
          <p>
            {/* Isi paragraf: penelitian skripsi, pemakai adalah peserta uji. */}
            Applify adalah aplikasi yang sedang diuji sebagai bagian dari penelitian skripsi di Program Studi Sistem Informasi,
            Universitas Kristen Duta Wacana. Kamu memakainya sebagai peserta uji coba, bukan sebagai layanan komersial.
            Fitur bisa berubah atau gagal selama pengujian.
          </p>
        </Section>

        {/* Bagian data yang disimpan. */}
        <Section title="Data apa yang disimpan">
          {/* Daftar bulat. */}
          <ul className="list-disc space-y-1.5 pl-5">
            {/* Satu <li> untuk tiap butir; `key` memakai teks butir. */}
            {/* Satu butir daftar per elemen DATA_STORED. Setara @foreach di Blade. */}
            {DATA_STORED.map((d) => <li key={d}>{d}</li>)}
          </ul>
          {/* Penegasan bahwa kolom kosong boleh dibiarkan. */}
          <p>Kamu memutuskan sendiri apa yang diisi. Kolom yang kosong tidak diwajibkan, kecuali yang ditandai wajib di formulir.</p>
        </Section>

        {/* Bagian pihak penerima data. */}
        <Section title="Siapa yang menerima data">
          {/* Daftar bulat. */}
          <ul className="list-disc space-y-1.5 pl-5">
            {/* Satu <li> untuk tiap butir. */}
            {/* Satu butir per penerima data. */}
            {SHARED_WITH.map((d) => <li key={d}>{d}</li>)}
          </ul>
          {/* Pernyataan tidak ada iklan dan penjualan data. */}
          <p>Kode aplikasi ini tidak punya fitur iklan maupun penjualan data.</p>
        </Section>

        {/* Bagian data untuk penelitian skripsi. */}
        <Section title="Data untuk penelitian skripsi">
          {/* Paragraf pemakaian hasil uji. */}
          <p>
            {/* Isi: dipakai untuk menilai kegunaan di laporan skripsi. */}
            Hasil pengujian, misalnya jawaban kuesioner atau catatan wawancara, dipakai untuk menilai kegunaan aplikasi dalam
            laporan skripsi.
          </p>
          {/* Paragraf anonimitas dan penghapusan. */}
          <p>
            {/* Isi: jawaban dilaporkan sebagai angka gabungan. */}
            Jawaban kuesioner dilaporkan sebagai angka gabungan, tanpa nama atau kontak peserta. Lama penyimpanan data
            penelitian disampaikan peneliti pada lembar persetujuan sebelum sesi uji. Untuk meminta datamu dihapus,
            hubungi peneliti lewat kontak di bawah.
          </p>
        </Section>

        {/* Bagian hal yang perlu diketahui tentang agen. */}
        <Section title="Hal yang perlu kamu tahu tentang agen">
          <ul className="list-disc space-y-1.5 pl-5">
            {/* Peringatan 1: hasil AI bisa salah. */}
            <li>Draf lamaran ditulis AI dan bisa salah. Baca dan sunting sebelum kamu menyetujuinya.</li>
            {/* Peringatan 2: kirim lamaran hanya sesudah disetujui. Ini inti desain human-in-the-loop (manusia memutuskan). */}
            <li>Tidak ada lamaran yang dikirim sebelum kamu menyetujuinya di halaman Persetujuan.</li>
            {/* Peringatan 3: kuota draf bulanan. */}
            <li>Kuota draf AI dihitung per bulan dan akan direset bulan depan.</li>
          </ul>
        </Section>

        {/* Bagian kontak peneliti. */}
        <Section title="Kontak peneliti">
          {/* Paragraf identitas peneliti. */}
          <p>
            {/* Nama peneliti dan label email; {" "} menambah satu spasi. */}
            Hans Gunawan, Program Studi Sistem Informasi, Universitas Kristen Duta Wacana. Email:{" "}
            {/* Tautan `mailto:` ke email peneliti. */}
            {/* Tautan mailto membuka aplikasi email; alamatnya dari konstanta di src/lib/privacyContent. */}
            <a href={`mailto:${RESEARCHER_EMAIL}`} className="text-primary underline underline-offset-2">{RESEARCHER_EMAIL}</a>
          </p>
          {/* Paragraf penunjuk ke halaman privasi. */}
          <p>
            {/* Kalimat pengantar tautan. */}
            Penjelasan lengkap tentang data, penyimpanan, dan penghapusan ada di{" "}
            {/* Tautan ke Kebijakan Privasi. */}
            {/* Tautan internal ke halaman Kebijakan Privasi. */}
            <Link to="/privacy" className="text-primary underline underline-offset-2">Kebijakan Privasi</Link>.
          </p>
        </Section>
      </main>
    </div>
  );
}

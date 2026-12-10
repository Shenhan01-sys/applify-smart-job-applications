/*
 * =====================================================================================================
 * NotQueuedNotice.tsx : penjelasan untuk persetujuan yang SENGAJA tidak diantre ke agen
 * =====================================================================================================
 *
 * PERAN FILE
 * Sebagian lowongan tidak bisa diisi otomatis oleh agen: LinkedIn hanya bisa dilamar sendiri oleh pengguna ("manual"), dan
 * lowongan berbasis email dikirim lewat panel Email di kartu yang sama ("email"). Untuk kasus itu backend menjawab
 * `queued: false` saat persetujuan disetujui. Komponen ini menggantikan kartu "Agen pengisi formulir" dengan kotak yang
 * menjelaskan jalurnya, plus (untuk jalur manual) satu tautan membuka halaman lowongan.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: src/components/AgentApplyStatus.tsx (`if (notQueued && !row) return <NotQueuedNotice ... />`).
 *   - Memakai: teks dan tipe di src/lib/approveOutcome.ts (NOT_QUEUED_HEADING, NOT_QUEUED_TEXT, NOT_QUEUED_OPEN_LABEL, NotQueuedRoute);
 *     safeJobUrl di src/lib/manualSubmit.ts untuk menyaring tautan.
 *   - Tes: tests/approvalTabs.test.ts (memastikan komponen ini tidak punya tombol "sudah terkirim").
 *
 * ANALOGI LARAVEL
 * Mirip Blade component `<x-not-queued-notice :route="$route" :job-url="$url" />` dengan @if untuk memilih ikon dan teks per jalur.
 * Tidak ada state; semuanya dari props.
 *
 * DAFTAR ISI
 *   - NotQueuedNotice (export default) : komponen.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa tidak ada tombol "sudah kukirim sendiri"?
 *   J: Status Terkirim hanya boleh datang dari log pengiriman sebenarnya, bukan dari klaim pengguna, supaya data lamaran bisa dipercaya.
 *   T: Kapan tautan buka lowongan tampil?
 *   J: Hanya untuk route "manual" dan hanya bila safeJobUrl lolos (tautan http/https yang aman). Untuk route "email" url = null.
 */

// lucide-react = pustaka ikon SVG berbentuk komponen React: ikon tautan keluar, surat (email), dan kirim.
import { ExternalLink, Mail, Send } from "lucide-react";
// Kamus judul dan teks per jalur ("manual" atau "email"), label tombol, dan tipe NotQueuedRoute (gabungan dua jalur itu).
import { NOT_QUEUED_HEADING, NOT_QUEUED_OPEN_LABEL, NOT_QUEUED_TEXT, type NotQueuedRoute } from "@/lib/approveOutcome";
// Penyaring tautan: hanya URL http(s) yang aman, selain itu null.
import { safeJobUrl } from "@/lib/manualSubmit";

// Props (destructuring): `route` = jalur ("manual" atau "email"); `jobUrl` = alamat lowongan (opsional, boleh null).
// Nilai kembali: JSX kotak putih berisi ikon + judul, teks penjelasan, dan (bila ada) tautan buka lowongan.
// Struktur JSX di bawah: <div data-testid data-route> > <h4> ikon+judul > <p> penjelasan > <a> tautan bila `url` ada (`{url && (...)}` = render bersyarat).
// Atribut target="_blank" dengan rel="noopener noreferrer" membuka tab baru tanpa memberi halaman tujuan akses ke tab Applify.
// Kalau diubah: mengganti kondisi `route === "manual"` pada `url` akan menampilkan tautan juga untuk jalur email.
/**
 * Pengganti kartu "Agen pengisi formulir" untuk persetujuan yang sengaja tidak diantre (backend: queued false).
 * LinkedIn hanya bisa dilamar sendiri; lowongan email langsung dikirim lewat panel Email di kartu yang sama.
 * Applify tidak punya tombol "sudah kukirim sendiri": status Terkirim hanya datang dari log pengiriman.
 */
export default function NotQueuedNotice({ route, jobUrl }: { route: NotQueuedRoute; jobUrl?: string | null }) {
  // `url` hanya terisi untuk jalur manual: safeJobUrl mengembalikan string aman atau null.
  const url = route === "manual" ? safeJobUrl(jobUrl) : null;
  // Ikon dipilih per jalur. `Icon` berhuruf kapital karena berisi komponen: ditulis `<Icon />` di JSX (React menganggap huruf kecil sebagai tag HTML).
  const Icon = route === "manual" ? Send : Mail;
  return ( // kembalikan kotak penjelasan
    // Kotak penjelasan; data-route memuat rute (manual atau email) untuk tes.
    <div data-testid="not-queued-notice" data-route={route} className="mt-3 rounded-xl border-2 border-black/[8%] bg-white px-3 py-2.5">
      {/* Judul penjelasan dengan ikon. */}
      <h4 className="inline-flex items-center gap-2 text-xs font-semibold">
        {/* Ikon sesuai rute dan judul rute. */}
        <Icon className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" /> {NOT_QUEUED_HEADING[route]}
      </h4>
      {/* Teks penjelasan sesuai rute. */}
      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{NOT_QUEUED_TEXT[route]}</p>
      {/* Tautan ke halaman lowongan, hanya untuk rute manual dan alamat sah. */}
      {url && (
        // Tautan buka halaman lowongan (hanya untuk rute manual dengan URL aman).
        <a
          // Alamat tujuan sudah disaring safeJobUrl.
          href={url}
          // Buka di tab baru.
          // Keamanan tautan keluar (tanpa akses ke jendela asal).
          target="_blank"
          rel="noopener noreferrer"
          // Kelas tampilan tombol tautan.
          className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[#0A5BE0] px-4 text-sm font-semibold text-white transition hover:bg-[#0256d3]"
        >
          {/* Ikon tautan luar. */}
          <ExternalLink className="h-4 w-4" aria-hidden="true" />
          {/* Teks tautan. */}
          {NOT_QUEUED_OPEN_LABEL}
          {/* Teks khusus pembaca layar: tautan terbuka di tab baru. */}
          <span className="sr-only"> (terbuka di tab baru)</span>
        </a>
      )}
    </div>
  );
}

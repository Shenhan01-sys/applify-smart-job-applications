/*
 * =====================================================================================================
 * AgentNextSteps.tsx : daftar bernomor "Langkah berikutnya" di kartu status lamaran (jalur Ekstensi Browser)
 * =====================================================================================================
 *
 * PERAN FILE
 * Komponen tampilan murni. Saat Ekstensi Browser berhenti sebelum tombol kirim akhir, kartu di halaman /approvals
 * menampilkan daftar langkah yang harus dilakukan pengguna sendiri di tab lowongan (misalnya "Tekan Kirim Sekarang
 * di panel ekstensi"). Komponen ini hanya menggambar daftar itu dan, di butir tertentu, satu tautan untuk membuka halaman
 * lowongan. Ia tidak mengirim lamaran dan tidak menyimpan apa pun.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: src/components/AgentApplyStatus.tsx (`{nextSteps && <AgentNextSteps items={nextSteps} jobUrl={jobUrl} />}`).
 *   - Bahan datanya dibuat di src/lib/nextStepsGuide.ts (buildNextStepGuide / nextStepGuideFor) dari log ekstensi
 *     `details.next_steps`; teks judul NEXT_STEPS_TITLE juga dari sana.
 *   - Memanggil: safeJobUrl di src/lib/manualSubmit.ts (menyaring tautan), OPEN_JOB_PAGE_LABEL di src/lib/agentApplyStatus.ts.
 *   - Tes: tests/nextStepsGuide.test.ts.
 *
 * ANALOGI LARAVEL
 * Mirip Blade component `<x-langkah-berikutnya :items="$items" :job-url="$url" />` yang hanya memakai @foreach untuk
 * menggambar daftar. Props (items, jobUrl) = atribut yang dilempar dari induknya (AgentApplyStatus); tidak ada state,
 * jadi komponen ini hanya dirender ulang bila induknya melempar props baru.
 *
 * DAFTAR ISI
 *   - AgentNextSteps (export default) : komponen daftar langkah.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa tautan buka lowongan memakai rel="noopener noreferrer" dan target="_blank"?
 *   J: _blank membuka tab baru; noopener mencegah halaman tujuan mengendalikan tab Applify lewat window.opener; noreferrer
 *      tidak mengirim alamat asal ke situs lowongan.
 *   T: Kenapa tautan lewat safeJobUrl dulu?
 *   J: URL lowongan berasal dari data tersimpan. safeJobUrl hanya meloloskan tautan http(s), jadi alamat berbahaya
 *      (misal javascript:) tidak pernah menjadi href. Bila tidak lolos, tombol tidak dirender.
 *   T: Apa yang terjadi bila `key` pada butir daftar dihapus?
 *   J: Aplikasi tetap tampil, tetapi React memberi peringatan di konsol dan tidak bisa mencocokkan butir lama dengan baru
 *      saat daftar berubah (bisa membuat elemen dibuat ulang tanpa perlu).
 */

// lucide-react = pustaka ikon SVG berbentuk komponen React. ExternalLink = ikon "buka di tab baru"; ListChecks = ikon daftar centang.
import { ExternalLink, ListChecks } from "lucide-react";
// Teks tombol "Buka halaman lowongan" (satu sumber teks supaya sama di semua kartu).
import { OPEN_JOB_PAGE_LABEL } from "@/lib/agentApplyStatus";
// Penyaring tautan: hanya mengembalikan URL http(s) yang aman, selain itu null (src/lib/manualSubmit.ts).
import { safeJobUrl } from "@/lib/manualSubmit";
// NEXT_STEPS_TITLE = judul daftar ("Langkah berikutnya"). `type NextStepItem` = tipe satu butir daftar (impor hanya untuk tipe).
import { NEXT_STEPS_TITLE, type NextStepItem } from "@/lib/nextStepsGuide";

// Props (destructuring dari objek argumen): `items` = daftar butir langkah (lead, label, tail, openTab, key); `jobUrl` = alamat
// halaman lowongan, boleh kosong. Tipe inline `{ items: NextStepItem[]; jobUrl?: string | null }`: tanda `?` berarti opsional.
// Nilai kembali: JSX berupa kotak biru berisi judul dan <ol> bernomor. Tidak ada state, tidak ada efek samping.
// Struktur JSX di bawah (komentar tidak boleh di dalam JSX): <div data-testid="agent-next-steps"> > <p> judul + ikon >
// <ol> yang di-.map() dari `items`; tiap <li key=...> berisi `lead`, lalu `label` tebal bila ada, lalu `tail` bila ada,
// lalu tautan "Buka halaman lowongan" hanya bila butir itu `openTab` DAN jobUrl aman.
// `{x && <b/>}` = render bersyarat (elemen muncul hanya bila x truthy), seperti @if di Blade; `<> ... </>` = Fragment,
// pembungkus tanpa elemen HTML.
// Kalau diubah: mengganti `item.openTab && openUrl` menjadi hanya `openUrl` akan menampilkan tombol buka tab di SEMUA butir.
/**
 * "Langkah berikutnya" saat Ekstensi Browser berhenti sebelum tombol kirim akhir. Daftar bernomor dari
 * `details.next_steps`. Hanya petunjuk dan satu tautan buka halaman lowongan: kartu ini tidak menyimpan sub-formulir,
 * tidak melanjutkan halaman, dan tidak mengirim lamaran. Semua itu diklik pengguna sendiri di tab lowongan.
 */
export default function AgentNextSteps({ items, jobUrl }: { items: NextStepItem[]; jobUrl?: string | null }) {
  // Hasil penyaringan: string URL aman atau null. Dipakai untuk href dan sebagai syarat tampilnya tautan.
  const openUrl = safeJobUrl(jobUrl);
  // `items.map(...)` di JSX = @foreach: mengubah tiap butir menjadi satu <li>. Atribut `key={item.key}` wajib unik agar React tahu
  // butir mana yang sama saat daftar berubah.
  return (
    // Wadah daftar langkah; penanda untuk tes otomatis.
    <div data-testid="agent-next-steps" className="mt-2 rounded-lg border-2 border-blue-100 bg-blue-50/60 px-3 py-2.5">
      {/* Judul panduan dengan ikon daftar. */}
      <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-950">
        {/* Ikon dan judul. */}
        <ListChecks className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" /> {NEXT_STEPS_TITLE}
      </p>
      {/* Daftar langkah bernomor. */}
      <ol className="mt-1.5 list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-blue-950 marker:font-semibold">
        {/* Satu butir per langkah. */}
        {items.map((item) => (
          // Satu butir langkah; key unik untuk React.
          <li key={item.key}>
            {/* Kalimat pembuka langkah. */}
            {item.lead}
            {/* Kata tebal di tengah kalimat, bila ada. */}
            {item.label && <> <strong className="font-semibold">{item.label}</strong></>}
            {/* Ekor kalimat, bila ada. */}
            {item.tail && <> {item.tail}</>}
            {/* Tautan buka tab lowongan, hanya bila langkah memintanya dan alamatnya sah. */}
            {item.openTab && openUrl && (
              // Tautan buka tab lowongan (hanya bila langkah meminta dan URL aman).
              <a
                // Alamat tujuan sudah disaring safeJobUrl.
                href={openUrl}
                // Buka di tab baru.
                // Cegah halaman tujuan mengakses jendela asal (keamanan).
                target="_blank"
                rel="noopener noreferrer"
                // Penanda untuk tes otomatis.
                data-testid="open-job-tab"
                // Kelas tampilan tombol tautan.
                className="mt-1.5 flex min-h-9 w-fit items-center gap-1.5 rounded-lg border-2 border-blue-200 bg-white px-3 py-1.5 font-semibold text-blue-950 transition-colors hover:bg-blue-100"
              >
                {/* Teks tautan dan ikon tautan luar. */}
                {OPEN_JOB_PAGE_LABEL} <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

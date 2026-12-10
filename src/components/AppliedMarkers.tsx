/*
 * =====================================================================================================
 * AppliedMarkers.tsx : penanda "sudah dilamar" di kartu lowongan dan di jendela Lamar dengan AI
 * =====================================================================================================
 *
 * PERAN FILE
 * Menggambar lencana kecil berwarna (sudah dilamar, perusahaan sama sudah dilamar, sedang berjalan) beserta tautan ke halaman
 * status dan catatan peringatan. Teks dan keadaannya TIDAK dihitung di sini: semua sudah dihitung oleh src/lib/appliedStatus.ts
 * dari jawaban server, lalu diterima komponen ini lewat props `view`. File ini hanya "menggambar".
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: src/components/JobCard.tsx (kartu di /jobs) dan src/components/AIApplyModal.tsx (jendela "Lamar dengan AI").
 *   - Menerima AppliedView/AppliedBadge (tipe) dari src/lib/appliedStatus.ts. Memanggil Link dari TanStack Router.
 *   - Tes end-to-end yang dirujuk penanda STATUS: tests/e2e/jobs-applied.spec.ts.
 *
 * ANALOGI LARAVEL
 * Mirip Blade component `<x-applied-markers :view="$view" />`. `view` = data siap pakai dari "ViewModel/Presenter"
 * (lib/appliedStatus.ts), sehingga komponen cukup @foreach lencana dan @if peringatan. Tidak ada state.
 *
 * DAFTAR ISI
 *   - TONE_CLASS    : peta nada lencana -> kelas warna Tailwind.
 *   - BadgeIcon     : memilih ikon sesuai nada.
 *   - AppliedMarkers: komponen utama (export).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa komponen ini tidak menghitung sendiri apakah lowongan sudah dilamar?
 *   J: Pemisahan tanggung jawab: logika (aturan 'satu lamaran per posisi', perusahaan sama) ada di lib/appliedStatus.ts yang
 *      mudah dites tanpa React; komponen hanya menampilkan.
 *   T: Apa yang tampil bila `view.badges` kosong dan tidak ada peringatan?
 *   J: Komponen mengembalikan null, jadi tidak ada elemen sama sekali di kartu.
 */

// Link dari TanStack Router = tautan antar halaman tanpa memuat ulang seluruh aplikasi (seperti route() di Blade, tetapi mulus).
import { Link } from "@tanstack/react-router";
// lucide-react = pustaka ikon SVG berbentuk komponen React: peringatan, gedung (perusahaan), centang (terkirim), jam (berjalan).
import { AlertTriangle, Building2, CheckCircle2, Clock } from "lucide-react";
// Hanya tipe TypeScript (hilang saat build): AppliedBadge = satu lencana; AppliedView = kumpulan lencana plus peringatan.
import type { AppliedBadge, AppliedView } from "@/lib/appliedStatus";

// Baris STATUS di bawah = penanda tahap pekerjaan (di sini: selesai dan lolos uji end-to-end, status BEKU: kode tidak diubah lagi).
// STATUS UAT-023: SELESAI | unit+integrasi LOLOS (tests/e2e/jobs-applied.spec.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs: Dexa Group dan Metrodata bertanda sudah dilamar, 7 kartu Dexa lain bertanda perusahaan sama, bukti vault 51) | BEKU: jangan ubah
/**
 * Penanda "sudah dilamar" pada kartu lowongan dan di jendela Lamar dengan AI (UAT-023, REQ-038).
 * Teks dan keadaan dihitung di lib/appliedStatus.ts dari jawaban server; komponen ini hanya menggambarnya.
 */

const TONE_CLASS: Record<AppliedBadge["tone"], string> = { // peta nada lencana -> kelas warna Tailwind
  sent: "border-emerald-200 bg-emerald-50 text-emerald-900", // terkirim: hijau
  company: "border-amber-300 bg-amber-50 text-amber-900", // lowongan atas nama perusahaan: kuning
  progress: "border-[#0A5BE0]/30 bg-[#0A5BE0]/5 text-[#0A5BE0]", // sedang berproses: biru
};

/*
 * Catatan untuk konstanta TONE_CLASS di atas: kamus (Record) dari nada lencana ke kelas CSS Tailwind (warna garis, latar, teks).
 * `Record<AppliedBadge["tone"], string>` = objek yang kuncinya wajib persis semua nilai tone ("sent" | "company" | "progress")
 * dan nilainya string. `AppliedBadge["tone"]` = mengambil tipe properti `tone` dari AppliedBadge (indexed access type).
 * Kalau diubah: menambah nada baru di lib/appliedStatus.ts tanpa menambahnya di TONE_CLASS langsung ditandai galat oleh TypeScript.
 */
/**
 * Memilih ikon lencana. Props: tone. Nilai kembali: JSX ikon. sent -> centang hijau, company -> gedung, selain itu -> jam.
 * `cls` dipakai bersama: h-3.5 w-3.5 = ukuran 14 px, shrink-0 = ikon tidak menyusut saat teks panjang.
 * aria-hidden="true" = ikon dekoratif, disembunyikan dari pembaca layar karena teks lencana sudah menjelaskan.
 */
function BadgeIcon({ tone }: { tone: AppliedBadge["tone"] }) {
  const cls = "h-3.5 w-3.5 shrink-0"; // kelas ukuran ikon bersama
  if (tone === "sent") return <CheckCircle2 className={cls} aria-hidden="true" />; // terkirim: ikon centang
  if (tone === "company") return <Building2 className={cls} aria-hidden="true" />; // lowongan perusahaan: ikon gedung
  return <Clock className={cls} aria-hidden="true" />; // selain itu: ikon jam
}

/**
 * Komponen penanda sudah dilamar.
 * Props (destructuring): `view` = AppliedView (daftar badges, warning, dst.); `onNavigate` = fungsi opsional yang dipanggil
 * saat tautan status diklik (mis. untuk menutup jendela modal sebelum pindah halaman).
 * Nilai kembali: null bila tidak ada lencana dan tidak ada peringatan; selain itu JSX daftar lencana + peringatan.
 * Struktur JSX di bawah: <div data-testid="applied-markers"> > untuk tiap badge: <span role="status"> ikon + teks, lalu
 * <Link> bila `badge.link` ada, lalu catatan `badge.detail` bila ada; setelah daftar lencana, <p role="note"> untuk
 * `view.warning` bila ada. `badges.map(...)` ~ @foreach; `{x && <b/>}` ~ @if (x) <b/> @endif.
 * Kalau diubah: `key={badge.tone}` mengandaikan satu lencana per nada; dua lencana bernada sama membuat key bentrok.
 */
export function AppliedMarkers({ view, onNavigate }: { view: AppliedView; /** Dipanggil saat tautan status diklik (mis. menutup jendela). */ onNavigate?: () => void }) {
  if (view.badges.length === 0 && !view.warning) return null; // tanpa lencana dan tanpa peringatan: tidak menggambar apa pun
  return ( // kembalikan penanda status lamaran
    // Wadah penanda status lamaran.
    <div data-testid="applied-markers" className="mt-2 space-y-1.5">
      {/* Satu baris per lencana; key memakai nada karena tiap nada paling banyak sekali. */}
      {view.badges.map((badge) => (
        // Satu baris per lencana; key = nada (unik per lencana).
        <div key={badge.tone} data-testid={`applied-badge-${badge.tone}`} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          {/* Lencana status; role status dibacakan pembaca layar. */}
          <span role="status" className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${TONE_CLASS[badge.tone]}`}>
            {/* Ikon sesuai nada. */}
            <BadgeIcon tone={badge.tone} />
            {/* Teks lencana. */}
            {badge.text}
          </span>
          {/* Tautan menuju halaman terkait, hanya bila lencana punya tautan. */}
          {badge.link && (
            // Tautan router ke halaman terkait.
            <Link
              // Tujuan dari data lencana.
              to={badge.link.to}
              // Saat diklik: panggil callback induk (mis. tutup panel).
              onClick={onNavigate}
              // Penanda untuk tes otomatis.
              data-testid={`applied-link-${badge.tone}`}
              // Kelas tampilan tautan.
              className="inline-flex min-h-11 items-center text-xs font-semibold text-[#0A5BE0] underline underline-offset-2 hover:text-[#16150F]"
            >
              {/* Teks tautan. */}
              {badge.link.label}
            </Link>
          )}
          {/* Rincian tambahan, hanya bila ada. */}
          {badge.detail && <span className="basis-full text-xs text-muted-foreground">{badge.detail}</span>}
        </div>
      ))}
      {/* Peringatan, hanya bila ada. */}
      {view.warning && (
        // Catatan peringatan.
        <p role="note" data-testid="applied-warning" className="flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
          {/* Ikon peringatan. */}
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {/* Teks peringatan. */}
          {view.warning}
        </p>
      )}
    </div>
  );
}

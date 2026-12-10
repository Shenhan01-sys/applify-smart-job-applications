/*
 * =====================================================================================================
 * HitlTrack.tsx : jalur visual "human-in-the-loop" lima langkah (draf AI sampai terkirim)
 * =====================================================================================================
 *
 * PERAN FILE
 * Menggambar lintasan horizontal berisi lima langkah: Draf AI, Persetujuanmu, Menunggu giliran, Agen isi form, Terkirim.
 * Sebuah "surat" kecil bergeser ke langkah yang sedang aktif. Langkah kedua (Persetujuanmu) adalah satu-satunya gerbang
 * yang menunggu manusia, jadi diberi gaya khusus. Inilah wujud visual prinsip Applify: lamaran tidak terkirim tanpa
 * persetujuan pengguna di halaman /approvals.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: src/components/AIApplyModal.tsx (jendela "Lamar dengan AI") dan src/components/ApprovalReviewModal.tsx
 *     (jendela tinjau persetujuan). Mereka menentukan `stage`; komponen ini hanya menggambar.
 *   - Memakai kamus label status di src/lib/statusVocabulary.ts (STATUS_TERM.waitingTurn) supaya kata "Menunggu giliran"
 *     sama di semua halaman.
 *   - Tes: tests/approveOutcome.test.ts (memeriksa teks "Langkah N dari 5" dan label langkah).
 *
 * ANALOGI LARAVEL
 * Mirip Blade component `<x-progress-steps :stage="$stage" caption="..." />` (komponen stepper). Props = atribut komponen;
 * tidak ada state, jadi posisi surat ditentukan murni dari prop `stage`.
 *
 * DAFTAR ISI
 *   - STEPS      : daftar lima langkah (kunci, label, ikon), dibuat `as const` agar tipenya persis literal.
 *   - HitlStage  : tipe gabungan kunci langkah ("draft" | "gate" | "queue" | "agent" | "sent").
 *   - HitlTrackProps : bentuk props.
 *   - HitlTrack  : komponen (export bernama).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Apa arti `as const` pada STEPS dan bagaimana HitlStage dibuat?
 *   J: `as const` membuat array menjadi baca-saja dengan nilai literal. `(typeof STEPS)[number]["key"]` = "ambil tipe properti key
 *      dari setiap elemen array", hasilnya gabungan lima teks. Jadi memberi stage="salah" langsung ditandai galat TypeScript.
 *   T: Bagaimana posisi surat dihitung?
 *   J: letterLeft = (indeks langkah aktif / (jumlah langkah - 1)) x 100 persen. Langkah ke-0 di 0 persen, langkah terakhir di 100 persen;
 *      CSS `transition` pada properti left membuat geseran halus.
 *   T: Kenapa layar sempit menampilkan kalimat "Langkah N dari 5"?
 *   J: Di layar sempit hanya label langkah aktif yang terlihat; kalimat itu memberi konteks urutan (ditambahkan sebagai perbaikan aksesibilitas).
 */

// lucide-react = pustaka ikon SVG berbentuk komponen React (Sparkles = draf AI, ShieldCheck = persetujuan, Layers = antrean,
// Bot = agen, Building2 = perusahaan penerima, FileText = surat).
import { Sparkles, ShieldCheck, Layers, Bot, Building2, FileText } from "lucide-react";
// Kamus teks status tunggal (src/lib/statusVocabulary.ts). Dipakai agar label langkah ketiga sama dengan label di halaman lain.
import { STATUS_TERM } from "@/lib/statusVocabulary";

// (Komentar lama di bawah menyebut dokumen kontrak visual; isinya menjelaskan bahwa surat berjalan di jalur dan gerbang pengguna berdenyut.)
// Visual contract: docs/design/hitl-approval-flow.md
// A draft letter travels along the human-in-the-loop track. The gate (index 1) is the only
// step that waits for the user, so it pulses while the letter sits there.

/*
 * STEPS: daftar lima langkah berurutan. Urutan array = urutan di layar = indeks yang dipakai untuk posisi surat.
 * Tiap elemen: key (pengenal), label (teks), icon (KOMPONEN ikon, bukan elemen; nanti dirender dengan `<Icon />`).
 * `as const` = baca-saja dan bertipe literal (bukan sekadar string).
 */
const STEPS = [
  { key: "draft", label: "Draf AI", icon: Sparkles }, // tahap 1: draf dibuat AI
  { key: "gate", label: "Persetujuanmu", icon: ShieldCheck }, // tahap 2: pengguna menyetujui (gerbang human-in-the-loop)
  { key: "queue", label: STATUS_TERM.waitingTurn, icon: Layers }, // tahap 3: menunggu giliran di antrean
  { key: "agent", label: "Agen isi form", icon: Bot }, // tahap 4: agen mengisi formulir
  { key: "sent", label: "Terkirim", icon: Building2 }, // tahap 5: lamaran terkirim
// as const: daftar tetap read-only sehingga key menjadi tipe literal.
] as const;

// Tipe turunan dari STEPS: gabungan semua nilai `key`. Dipakai sebagai tipe prop `stage`.
export type HitlStage = (typeof STEPS)[number]["key"];

/**
 * Props komponen: stage = langkah yang sedang aktif (wajib); caption = kalimat singkat di bawah jalur (opsional, `?`);
 * className = kelas CSS tambahan dari pemanggil.
 */
interface HitlTrackProps {
  stage: HitlStage; // tahap yang sedang aktif
  /** Short caption under the track, e.g. where the letter is waiting. */
  caption?: string;
  className?: string; // kelas tambahan dari pemanggil
}

/**
 * Komponen jalur persetujuan.
 * Props (destructuring dari HitlTrackProps): stage, caption, className (bawaan teks kosong).
 * Nilai kembali: JSX kotak berisi surat bergeser, daftar bernomor lima langkah, kalimat "Langkah N dari 5" (hanya layar
 * sempit) dan caption.
 * Langkah kerja: (1) cari indeks langkah aktif; (2) hitung posisi surat dalam persen; (3) tiap langkah diberi status done
 * (indeks lebih kecil dari aktif), active (sama), atau menunggu (lebih besar); gaya warna mengikuti status itu.
 * Kasus tepi: stage yang tidak ada di STEPS menghasilkan indeks -1 (tipe TypeScript mencegah ini, tetapi bila terjadi,
 * kalimat "Langkah N dari 5" disembunyikan oleh `current >= 0`).
 * Efek samping: tidak ada.
 * Kalau diubah: mengganti pembagi `STEPS.length - 1` menjadi `STEPS.length` membuat surat tidak pernah mencapai ujung kanan.
 */
export function HitlTrack({ stage, caption, className = "" }: HitlTrackProps) {
  // findIndex mengembalikan indeks elemen pertama yang cocok (0 sampai 4), atau -1 bila tidak ada. Padanan SQL kasar: posisi baris
  // dalam urutan hasil. Tanda `(s) => s.key === stage` adalah fungsi panah (arrow function) kecil pembanding.
  const current = STEPS.findIndex((s) => s.key === stage);
  // Template string (tanda backtick) dengan ekspresi `${...}`: menghasilkan teks seperti "50%". Dipakai sebagai nilai CSS `left`.
  const letterLeft = `${(current / (STEPS.length - 1)) * 100}%`;

  // Struktur JSX di bawah (komentar tidak boleh ditaruh di dalam JSX selain yang sudah ada): kotak luar > <div relative>
  // berisi (a) surat bergeser (absolute, `left` = letterLeft), (b) <ol> lima langkah dengan garis penghubung SVG, > kalimat
  // "Langkah N dari 5" untuk layar sempit > caption bila ada.
  // `STEPS.map((step, i) => {...})` ~ @foreach($steps as $i => $step). Di dalamnya: `const Icon = step.icon` mengambil komponen ikon
  // (huruf kapital wajib agar React menganggapnya komponen); done/active/isGate menentukan kelas warna lewat ternary berlapis.
  // `aria-current="step"` memberi tahu pembaca layar langkah mana yang aktif; `aria-hidden` menyembunyikan elemen dekoratif.
  return (
    // Kartu pembungkus; className dari pemanggil ditambahkan di akhir (template string).
    <div className={`rounded-2xl border-2 border-[#16150F]/10 bg-[#F4F1E8] px-5 pt-9 pb-4 ${className}`}>
      {/* Wadah posisi relatif untuk surat bergerak dan lintasan. */}
      <div className="relative">
        {/* the letter: slides to the current step */}
        <div
          // Posisi huruf: absolut di atas lintasan, bergeser lewat properti left.
          className="absolute -top-8 -translate-x-1/2 transition-[left] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
          // left dihitung dari tahap aktif (letterLeft), diberi animasi geser lewat transition.
          style={{ left: letterLeft }}
          // Dekorasi saja: disembunyikan dari pembaca layar (aria-hidden).
          aria-hidden
        >
          {/* Kotak "Surat" bergerak mengikuti tahap aktif. */}
          <div className="animate-dbBotIdle flex items-center gap-1 rounded-md border-2 border-[#16150F] bg-white px-1.5 py-0.5 shadow-[2px_2px_0_#16150F]">
            {/* Ikon berkas. */}
            <FileText className="h-3 w-3 text-[#16150F]" />
            {/* Tulisan Surat. */}
            <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#16150F]">Surat</span>
          </div>
        </div>

        {/* Daftar tahap (ol) dengan label aksesibilitas. */}
        <ol aria-label="Alur persetujuan lamaran" className="relative flex items-start justify-between">
          {/* flowing connector behind the nodes */}
          <svg className="pointer-events-none absolute left-4 right-4 top-4 h-1 w-[calc(100%-2rem)]" preserveAspectRatio="none" aria-hidden>
            {/* Garis lintasan putus-putus antar tahap. */}
            <line x1="0" y1="2" x2="100%" y2="2" stroke="#16150F" strokeOpacity="0.25" strokeWidth="2" className="path-flow animate-dbDataFlow" />
          </svg>

          {/* Satu butir per tahap. */}
          {STEPS.map((step, i) => {
            const Icon = step.icon; // komponen ikon tahap ini
            const done = i < current; // true bila tahap ini sudah lewat
            const active = i === current; // true bila tahap ini yang aktif
            const isGate = step.key === "gate"; // true bila tahap ini gerbang persetujuan (warna khusus)
            return ( // kembalikan satu tahap
              // Satu tahap: key unik untuk React; aria-current menandai tahap aktif bagi pembaca layar.
              <li key={step.key} aria-current={active ? "step" : undefined} className="relative z-10 flex w-12 flex-col items-center gap-1.5 text-center sm:w-16">
                {/* Lingkaran tahap dan ikonnya. */}
                <span className="relative grid h-8 w-8 place-items-center">
                  {/* Denyut penanda hanya pada tahap aktif. */}
                  {active && (
                    // Efek denyut di belakang lingkaran tahap yang aktif.
                    <span className="animate-dbPingSubtle absolute inset-0 rounded-full bg-[#D2F801]" aria-hidden />
                  )}
                  {/* Lingkaran bernomor; warna menurut aktif, selesai, atau belum. */}
                  <span
                    // Kelas lingkaran tahap: dasar tetap ditambah kelas warna menurut status (template string).
                    className={`relative grid h-8 w-8 place-items-center rounded-full border-2 transition-colors duration-500 ${
                      // Kelas warna lingkaran: aktif, sudah lewat, atau belum tercapai.
                      active
                        // Aktif: gerbang persetujuan berwarna gelap,
                        ? isGate
                          ? "border-[#16150F] bg-[#16150F] text-[#D2F801]"
                          // aktif biasa berwarna hijau-limau;
                          : "border-[#16150F] bg-[#D2F801] text-[#16150F]"
                        // bukan aktif: sudah lewat berwarna biru,
                        : done
                          ? "border-[#0A5BE0] bg-[#0A5BE0] text-white"
                          // belum tercapai berwarna pudar.
                          : "border-[#16150F]/20 bg-white text-[#16150F]/35"
                    }`}
                  >
                    {/* Ikon tahap. */}
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                </span>
                {/* on narrow screens only the active step keeps its label (the others stay readable via sr-only) */}
                {!active && <span className="sr-only sm:hidden">{step.label}</span>}
                {/* Label tahap; disembunyikan di layar kecil kecuali tahap aktif. */}
                <span
                  // Kelas label: dasar tetap ditambah warna menurut status; label disembunyikan di layar kecil bila tidak aktif.
                  className={`whitespace-nowrap text-xs leading-tight font-semibold ${
                    // Warna label: aktif gelap, sudah lewat biru, belum tercapai pudar.
                    active ? "text-[#16150F]" : done ? "text-[#0A5BE0]" : "text-[#16150F]/40"
                  } ${active ? "" : "hidden sm:block"}`}
                >
                  {/* Teks label. */}
                  {step.label}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
      {/* Layar sempit hanya memberi label langkah aktif di bawah ikonnya; kalimat ini memberi konteks urutannya (ON-09). */}
      {current >= 0 && (
        // Ringkasan satu baris untuk layar kecil, hanya bila tahap dikenal (current >= 0).
        <p className="mt-3 text-center text-xs font-semibold text-[#16150F] sm:hidden">
          {/* Teks: Langkah ke-N dari total: nama tahap (indeks mulai 0, jadi ditambah 1). */}
          Langkah {current + 1} dari {STEPS.length}: {STEPS[current].label}
        </p>
      )}
      {/* Keterangan opsional dari pemanggil. */}
      {caption && <p className="mt-3 text-center text-xs text-[#16150F]/70">{caption}</p>}
    </div>
  );
}

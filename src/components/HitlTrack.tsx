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
  { key: "draft", label: "Draf AI", icon: Sparkles },
  { key: "gate", label: "Persetujuanmu", icon: ShieldCheck },
  { key: "queue", label: STATUS_TERM.waitingTurn, icon: Layers },
  { key: "agent", label: "Agen isi form", icon: Bot },
  { key: "sent", label: "Terkirim", icon: Building2 },
] as const;

// Tipe turunan dari STEPS: gabungan semua nilai `key`. Dipakai sebagai tipe prop `stage`.
export type HitlStage = (typeof STEPS)[number]["key"];

/**
 * Props komponen: stage = langkah yang sedang aktif (wajib); caption = kalimat singkat di bawah jalur (opsional, `?`);
 * className = kelas CSS tambahan dari pemanggil.
 */
interface HitlTrackProps {
  stage: HitlStage;
  /** Short caption under the track, e.g. where the letter is waiting. */
  caption?: string;
  className?: string;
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
    <div className={`rounded-2xl border-2 border-[#16150F]/10 bg-[#F4F1E8] px-5 pt-9 pb-4 ${className}`}>
      <div className="relative">
        {/* the letter: slides to the current step */}
        <div
          className="absolute -top-8 -translate-x-1/2 transition-[left] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ left: letterLeft }}
          aria-hidden
        >
          <div className="animate-dbBotIdle flex items-center gap-1 rounded-md border-2 border-[#16150F] bg-white px-1.5 py-0.5 shadow-[2px_2px_0_#16150F]">
            <FileText className="h-3 w-3 text-[#16150F]" />
            <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#16150F]">Surat</span>
          </div>
        </div>

        <ol aria-label="Alur persetujuan lamaran" className="relative flex items-start justify-between">
          {/* flowing connector behind the nodes */}
          <svg className="pointer-events-none absolute left-4 right-4 top-4 h-1 w-[calc(100%-2rem)]" preserveAspectRatio="none" aria-hidden>
            <line x1="0" y1="2" x2="100%" y2="2" stroke="#16150F" strokeOpacity="0.25" strokeWidth="2" className="path-flow animate-dbDataFlow" />
          </svg>

          {STEPS.map((step, i) => {
            const Icon = step.icon;
            const done = i < current;
            const active = i === current;
            const isGate = step.key === "gate";
            return (
              <li key={step.key} aria-current={active ? "step" : undefined} className="relative z-10 flex w-12 flex-col items-center gap-1.5 text-center sm:w-16">
                <span className="relative grid h-8 w-8 place-items-center">
                  {active && (
                    <span className="animate-dbPingSubtle absolute inset-0 rounded-full bg-[#D2F801]" aria-hidden />
                  )}
                  <span
                    className={`relative grid h-8 w-8 place-items-center rounded-full border-2 transition-colors duration-500 ${
                      active
                        ? isGate
                          ? "border-[#16150F] bg-[#16150F] text-[#D2F801]"
                          : "border-[#16150F] bg-[#D2F801] text-[#16150F]"
                        : done
                          ? "border-[#0A5BE0] bg-[#0A5BE0] text-white"
                          : "border-[#16150F]/20 bg-white text-[#16150F]/35"
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                </span>
                {/* on narrow screens only the active step keeps its label (the others stay readable via sr-only) */}
                {!active && <span className="sr-only sm:hidden">{step.label}</span>}
                <span
                  className={`whitespace-nowrap text-xs leading-tight font-semibold ${
                    active ? "text-[#16150F]" : done ? "text-[#0A5BE0]" : "text-[#16150F]/40"
                  } ${active ? "" : "hidden sm:block"}`}
                >
                  {step.label}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
      {/* Layar sempit hanya memberi label langkah aktif di bawah ikonnya; kalimat ini memberi konteks urutannya (ON-09). */}
      {current >= 0 && (
        <p className="mt-3 text-center text-xs font-semibold text-[#16150F] sm:hidden">
          Langkah {current + 1} dari {STEPS.length}: {STEPS[current].label}
        </p>
      )}
      {caption && <p className="mt-3 text-center text-xs text-[#16150F]/70">{caption}</p>}
    </div>
  );
}

/**
 * ============================================================================================
 * AgentManualSubmit.tsx : panel "Kirim sendiri di situs lowongan"
 * ============================================================================================
 *
 * PERAN FILE
 * Kadang agen (worker Playwright atau Ekstensi Browser) sudah mengisi formulir lowongan tetapi berhenti SEBELUM
 * menekan tombol kirim (log percobaan berstatus "ready"). Sesi browser agen ada di server, jadi pengguna tidak bisa
 * menekan kirim di sana. Panel ini memberi jalan keluar: tombol membuka formulir lowongan di tab baru, tombol
 * menyalin cover letter yang disetujui, daftar isian yang diisi agen (bisa disalin satu per satu), dan, bila
 * masuk akal, tombol "Coba kirim otomatis lagi". Panel TIDAK mengirim lamaran sendiri dan tidak mengubah status
 * lamaran; semua itu hanya bantuan agar pengguna bisa melamar manual dengan bahan yang sudah disiapkan agen.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipakai oleh src/routes/approvals.tsx (kartu approved yang belum kedaluwarsa dan belum terkirim) dan
 *     src/routes/applications.tsx (jendela detail Lamaran Saya, dengan loadCoverLetter agar surat dimuat sendiri).
 *   - Memutuskan apakah panel tampil: manualSubmitState(row) di src/lib/manualSubmit.ts (null = panel tidak digambar).
 *     Fungsi itu juga memutuskan jenis kasus (not_allowed, required_remaining, page_mismatch, other) dan canRerun.
 *   - Bahan salin: copyableFields(), cleanCoverLetter(), copyText() di src/lib/manualSubmit.ts.
 *   - Memuat surat (bila diminta): loadApprovedCoverLetter() di src/services/manualSubmitService.ts -> GET /api/approvals/:id.
 *   - "Coba kirim otomatis lagi": rerunApproval() di src/services/formAnswerService.ts -> POST /api/approvals/:id/rerun.
 *   - Tombol "Sudah terkirim", "Tutup", dan lainnya BUKAN di sini, tetapi di OutcomeActions.tsx.
 *
 * ANALOGI LARAVEL
 *   Mirip partial Blade @include('manual-submit') yang hanya tampil bila sebuah accessor/policy mengembalikan non-null.
 *   Tombol salin ~ JavaScript kecil yang memanggil navigator.clipboard (tidak ada padanan langsung di Laravel karena berjalan di browser pengguna).
 *
 * DAFTAR ISI
 *   - PRIMARY / OUTLINE / COPY_BUTTON : kelas Tailwind tombol.
 *   - LetterState                     : tipe status pemuatan surat (union terdiskriminasi).
 *   - Props                           : data dan callback dari induk.
 *   - AgentManualSubmit               : komponen utama: tiga useEffect, fungsi copy, fungsi rerun, dan JSX panel.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   1. "Apakah Applify mengirim lamaran lewat panel ini?"
 *      Tidak. Panel hanya membuka formulir dan menyediakan bahan salin. Lamaran terkirim bila pengguna menekan kirim sendiri di
 *      situs lowongan; status "Terkirim" di Applify tetap hanya berasal dari log agen/email, atau dari pernyataan pengguna
 *      lewat tombol "Sudah terkirim" di OutcomeActions (ditandai sebagai konfirmasi pengguna).
 *   2. "Kenapa tombol 'Coba kirim otomatis lagi' tidak selalu ada?"
 *      Hanya muncul bila state.canRerun true, yaitu untuk not_allowed dan page_mismatch. Daftar situs yang diizinkan atau alamat
 *      lowongan bisa berubah di server, jadi mencoba ulang masuk akal; isian wajib yang kosong tidak berubah sendiri.
 *   3. "Kenapa `if (!state) return null` sesudah semua hook?"
 *      Aturan Hooks: hook harus dipanggil dalam urutan dan jumlah yang sama di setiap render; return dini hanya boleh sesudah hook terakhir.
 *   4. "Apa gunanya useRef untuk copyTimer?"
 *      Menyimpan nomor timer "Tersalin" 2,5 detik supaya bisa dibatalkan saat menyalin lagi atau saat komponen dicopot, tanpa memicu render ulang.
 */

// React = pustaka UI. Hook yang dipakai:
//  - useState  : variabel milik komponen; setX(nilai) menyimpan nilai baru DAN memicu render ulang (fungsi komponen dipanggil lagi,
//                hasil JSX baru dibandingkan dengan yang lama, hanya selisihnya yang diubah di browser). Analogi: variabel Livewire.
//  - useEffect : kode yang jalan SESUDAH tampil, dan jalan ulang bila nilai di array dependensi berubah; fungsi yang dikembalikannya = cleanup.
//  - useRef    : kotak penyimpan nilai yang bertahan antar render, tetapi mengubahnya TIDAK memicu render ulang.
//  - useId     : ID unik stabil untuk menghubungkan judul dengan <section> (aksesibilitas).
import { useEffect, useId, useRef, useState } from "react";
// lucide-react = pustaka ikon SVG; tiap ikon adalah komponen. Check/Copy = salin, ExternalLink = buka tab baru, FileText = surat,
// Loader2 = spinner, RotateCcw = ulangi, Send = kirim, CheckCircle2 = sukses.
import { Check, CheckCircle2, Copy, ExternalLink, FileText, Loader2, RotateCcw, Send } from "lucide-react";
// AgentApplyRow = bentuk status agen satu persetujuan (gabungan baris antrean + log percobaan). `import type` = hanya tipe, hilang saat build.
// Alias "@/" = folder src/.
import type { AgentApplyRow } from "@/lib/agentApplyStatus";
// Dari src/lib/manualSubmit.ts (teks dan fungsi murni, tanpa React):
//  - COPIED_TEXT, *_LABEL, *_TEXT, MANUAL_* : teks tampilan (judul, langkah, label tombol, status memuat/gagal).
//  - manualSubmitState(row) : null bila panel tidak perlu; selain itu { kind, text, canRerun }.
//  - cleanCoverLetter(x)    : teks surat yang sudah di-trim, atau null bila kosong/bukan teks.
//  - copyableFields(list)   : daftar isian agen -> baris { key, label, kind, shown, copy } yang bisa disalin.
//  - copyText(teks, navigator) : menyalin ke papan klip; mengembalikan { ok: true } atau { ok: false, error } (tidak melempar).
//  - safeJobUrl(x)          : hanya URL http(s) yang dipakai sebagai tautan; selain itu null.
import {
  COPIED_TEXT,
  COPY_LETTER_LABEL,
  COPY_PANEL_LABEL,
  LETTER_LOADING_TEXT,
  LETTER_UNAVAILABLE_TEXT,
  MANUAL_HEADING,
  MANUAL_STEPS_TEXT,
  NO_JOB_URL_TEXT,
  OPEN_FORM_LABEL,
  RERUN_BUSY_LABEL,
  RERUN_LABEL,
  RERUN_NOTE_TEXT,
  cleanCoverLetter,
  copyText,
  copyableFields,
  manualSubmitState,
  safeJobUrl,
} from "@/lib/manualSubmit";
// rerunApproval(id) = POST /api/approvals/:id/rerun (antre ulang tugas agen). describeRerunError = status HTTP -> pesan Indonesia.
import { describeRerunError, rerunApproval } from "@/services/formAnswerService";
// loadApprovedCoverLetter(id) = GET /api/approvals/:id lalu mengambil cover_letter yang sudah dibersihkan (string atau null). Melempar bila persetujuan tidak terbaca.
import { loadApprovedCoverLetter } from "@/services/manualSubmitService";

// Tiga string kelas Tailwind CSS (gaya langsung di atribut class). PRIMARY = tombol biru terisi ("Buka formulir lowongan"),
// OUTLINE = tombol putih berbingkai ("Salin cover letter", "Coba kirim otomatis lagi"), COPY_BUTTON = tombol "Salin" kecil per isian.
// `min-h-11` = tinggi minimum 44 px (ukuran sentuh yang nyaman); `disabled:` = gaya saat tombol dimatikan.
const PRIMARY = "inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[#0A5BE0] px-4 text-sm font-semibold text-white transition hover:bg-[#0256d3] disabled:cursor-not-allowed disabled:opacity-60";
const OUTLINE = "inline-flex min-h-11 items-center gap-1.5 rounded-lg border-2 border-[#999999] bg-white px-4 text-sm font-semibold transition hover:bg-black/[4%] disabled:cursor-not-allowed disabled:opacity-60";
const COPY_BUTTON = "inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg border-2 border-black/[10%] bg-white px-3 text-xs font-semibold transition hover:bg-black/[4%]";

/**
 * Status pemuatan cover letter sebagai "union terdiskriminasi": properti `phase` menentukan bentuknya.
 *  - { phase: "idle" | "loading" | "error" } : belum diminta, sedang dimuat, atau gagal dimuat.
 *  - { phase: "ready"; text: string | null } : selesai; text null bila surat kosong.
 * Setelah memeriksa `letter.phase === "ready"`, TypeScript tahu `letter.text` boleh dibaca.
 */
type LetterState = { phase: "idle" | "loading" | "error" } | { phase: "ready"; text: string | null };

/**
 * Props dari induk (tanda `?` = opsional):
 *  - approvalId       : id persetujuan; tanpa ini tombol coba lagi tidak tampil dan surat tidak bisa dimuat.
 *  - row              : percobaan agen terbaru (fakta log + status tugas); null/undefined -> panel tidak digambar.
 *  - jobUrl           : jobs.external_url untuk tombol "Buka formulir lowongan" (disaring safeJobUrl).
 *  - coverLetter      : surat yang disetujui bila induk sudah memilikinya (approvals.tsx). Bila kosong dan loadCoverLetter true, dimuat sendiri.
 *  - loadCoverLetter  : minta komponen memuat surat dari server (dipakai applications.tsx).
 *  - onRerun          : callback sesudah backend menerima tugas ulang.
 *  - className        : kelas luar (bawaan "mt-3").
 */
interface Props {
  /** Persetujuan yang dipakai percobaan agen. Tanpa ini tombol coba lagi tidak tampil. */
  approvalId?: string | null;
  /** Percobaan agen terbaru (fakta dari log, dan status tugas bila ada). */
  row: AgentApplyRow | null | undefined;
  /** jobs.external_url. Hanya alamat http(s) yang dipakai. */
  jobUrl?: string | null;
  /** Cover letter yang disetujui. Dibiarkan kosong (undefined) bersama loadCoverLetter agar dimuat dari persetujuan. */
  coverLetter?: string | null;
  loadCoverLetter?: boolean;
  /** Sesudah backend menerima tugas ulang, supaya halaman memperbarui status agen dan memulai polling. */
  onRerun?: (approvalId: string) => void;
  className?: string;
}

/**
 * Komponen utama (default export). (Deskripsi singkat dari penulis awal ada di blok komentar tepat di bawah ini. Catatan: kalimat
 * "Applify tidak punya tombol 'sudah kukirim sendiri'" di sana sudah tidak sepenuhnya benar; sekarang ada "Sudah terkirim" di OutcomeActions.tsx,
 * yang ditandai sebagai konfirmasi pengguna.)
 *
 * Alur tiap render: (1) siapkan id dan state; (2) pasang tiga effect; (3) hitung `state = manualSubmitState(row)` dan return null bila null;
 * (4) hitung url dan fields; (5) definisikan copy() dan rerun(); (6) gambar JSX.
 *
 * Efek samping: GET surat (bila diminta), POST rerun, menulis ke papan klip pengguna, console.warn bila surat gagal dimuat.
 * Kalau diubah: menaruh `if (!state) return null;` di atas useEffect/useState membuat jumlah hook berubah antar render dan React melempar galat.
 */
/**
 * "Kirim sendiri di situs lowongan": jalan keluar saat agen mengisi formulir lalu berhenti sebelum tombol kirim
 * (log ready). Sesi browser agen ada di server dan tidak bisa dijangkau pengguna, jadi pengguna membuka formulir
 * lowongan di tab baru, lalu menyalin isian dan cover letter dari agen. Applify tidak punya tombol "sudah
 * kukirim sendiri": status Terkirim hanya datang dari log pengiriman agen atau email. Bila situs nanti diizinkan,
 * "Coba kirim otomatis lagi" menjalankan agen lagi lewat endpoint rerun yang sama dengan alur pertanyaan dan
 * kode keamanan. Alur itu (pertanyaan, kode) punya komponennya sendiri dan tidak tampil di sini.
 */
export default function AgentManualSubmit({
  approvalId,
  row,
  jobUrl,
  coverLetter,
  loadCoverLetter = false,
  onRerun,
  className = "mt-3",
}: Props) {
  // ID unik instance untuk menyambungkan <h4> dengan <section aria-labelledby> (pembaca layar membaca judul sebagai nama bagian).
  const uid = useId();
  const headingId = `${uid}-heading`;
  // state = null (panel tidak perlu) atau { kind, text, canRerun }. Hanya dipanggil sekali per render; hasilnya dipakai di bawah.
  // visible = `!!state`: tanda seru ganda mengubah objek/null menjadi true/false.
  const state = manualSubmitState(row);
  const visible = !!state;

  // ---- State komponen (bentuk: const [nilai, setNilai] = useState(awal)) ----
  // `useState<LetterState>(...)` = generics: menyebut tipe nilai state.
  // letter       : status pemuatan surat (idle/loading/error/ready).
  const [letter, setLetter] = useState<LetterState>({ phase: "idle" });
  // copied       : key tombol yang baru berhasil menyalin ("letter" atau key isian), atau null. Dipakai mengganti label menjadi "Tersalin".
  const [copied, setCopied] = useState<string | null>(null);
  // copyError    : pesan bila penyalinan gagal (halaman non-HTTPS, izin ditolak); "" = tidak ada. Kotak kuning menampilkan teks surat sebagai cadangan.
  const [copyError, setCopyError] = useState("");
  // busy         : permintaan rerun sedang berjalan.
  const [busy, setBusy] = useState(false);
  // error        : pesan galat rerun; "" = tidak ada.
  const [error, setError] = useState("");
  // rerunStarted : tugas ulang sudah diterima backend; menampilkan catatan hijau dan mematikan tombol coba lagi.
  const [rerunStarted, setRerunStarted] = useState(false);
  // copyTimer.current menyimpan nomor timer "Tersalin" (window.setTimeout mengembalikan angka). useRef: nilai bertahan antar render
  // tanpa memicu render ulang bila diubah.
  const copyTimer = useRef<number | undefined>(undefined);

  // Effect "cleanup saja": fungsi luar (`() => ...`) dijalankan sekali saat pasang dan mengembalikan fungsi pembersih; pembersih itu dijalankan
  // saat komponen dicopot, membatalkan timer "Tersalin" agar tidak memanggil setCopied pada komponen yang sudah hilang. Dependensi [] = sekali.
  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  // givenLetter : surat dari induk (props) yang sudah dibersihkan, atau null.
  // Cover letter yang disetujui: dari properti bila ada, selain itu dimuat dari persetujuan (jendela detail Lamaran Saya).
  const givenLetter = cleanCoverLetter(coverLetter);
  /**
   * Effect pemuat surat: memuat cover letter dari server hanya bila perlu.
   * Syarat BATAL (return dini): panel tidak tampil, surat sudah diberikan induk, loadCoverLetter tidak diminta, atau tidak ada approvalId.
   * Langkah: alive = true -> setLetter loading -> loadApprovedCoverLetter(id) -> sukses: setLetter ready (hanya bila alive);
   * galat: console.warn + setLetter error (hanya bila alive). Cleanup: alive = false supaya jawaban terlambat tidak mengubah state.
   * Dependensi [visible, givenLetter, loadCoverLetter, approvalId]: effect jalan ulang bila salah satunya berubah.
   * Kalau diubah: bila `alive` dihapus, jawaban lama bisa menimpa state setelah komponen dicopot atau approvalId berganti.
   */
  useEffect(() => {
    if (!visible || givenLetter || !loadCoverLetter || !approvalId) return;
    let alive = true;
    setLetter({ phase: "loading" });
    loadApprovedCoverLetter(approvalId)
      // Rantai Promise: `.then(sukses).catch(galat)` setara try/await/catch. `alive && setLetter(...)` = hanya panggil setLetter bila alive true
      // (evaluasi hubung singkat).
      .then((text) => alive && setLetter({ phase: "ready", text }))
      .catch((err) => {
        console.warn("[manualSubmit] cover letter belum bisa dimuat:", err);
        if (alive) setLetter({ phase: "error" });
      });
    return () => {
      alive = false;
    };
  }, [visible, givenLetter, loadCoverLetter, approvalId]);
  // letterText : surat yang akan dipakai tombol salin. `a ?? b` = pakai b hanya bila a null/undefined (surat dari induk didahulukan); bila tidak
  // ada, pakai hasil pemuatan (hanya bila phase "ready").
  const letterText = givenLetter ?? (letter.phase === "ready" ? letter.text : null);

  // attemptAt : waktu log percobaan agen terbaru, atau null. `row?.logged_at` = optional chaining (aman bila row null). Dipakai sebagai kunci
  // effect di bawah: setiap percobaan baru (log baru) mereset catatan "agen berjalan lagi" dan galat lama.
  // Percobaan agen baru (log baru): catatan "agen berjalan lagi" dan galat lama tidak berlaku lagi.
  const attemptAt = row?.logged_at ?? null;
  // Effect kedua (reset): jalan saat pertama tampil dan setiap `attemptAt` berubah (dependensi [attemptAt]).
  useEffect(() => {
    setRerunStarted(false);
    setError("");
  }, [attemptAt]);

  // Return dini: panel tidak perlu tampil. SESUDAH semua hook di atas (aturan Hooks). Jangan menaruh hook baru di bawah baris ini.
  if (!state) return null;

  // url : tautan formulir yang aman (http/https saja), atau null sehingga ditampilkan teks "Alamat lowongan tidak tersimpan".
  const url = safeJobUrl(jobUrl);
  // fields : isian yang diisi agen dalam bentuk baris yang bisa disalin (array kosong bila log tidak mencatat isian).
  const fields = copyableFields(row?.filled_fields);

  /**
   * Menyalin teks ke papan klip dan menampilkan umpan balik singkat.
   * @param key   penanda tombol ("letter" atau key isian) agar hanya tombol itu yang berubah menjadi "Tersalin".
   * @param text  teks yang disalin.
   * Langkah: copyText(text, navigator) -> res.ok ? hapus pesan galat, setCopied(key), pasang timer 2500 ms untuk menghapus tanda
   * (timer lama dibatalkan dulu supaya tidak saling tumpang) : setCopied(null) dan setCopyError(res.error).
   * `typeof navigator !== "undefined" ? navigator : null` = aman bila kode dijalankan tanpa browser (mis. tes).
   * Kalau diubah: tanpa clearTimeout, menyalin dua kali berturut-turut membuat tanda "Tersalin" hilang lebih cepat dari seharusnya.
   */
  async function copy(key: string, text: string) {
    const res = await copyText(text, typeof navigator !== "undefined" ? navigator : null);
    window.clearTimeout(copyTimer.current);
    if (res.ok) {
      setCopyError("");
      setCopied(key);
      copyTimer.current = window.setTimeout(() => setCopied(null), 2500);
    } else {
      setCopied(null);
      setCopyError(res.error);
    }
  }

  /**
   * Tombol "Coba kirim otomatis lagi": antre ulang tugas agen untuk persetujuan ini (POST /api/approvals/:id/rerun lewat rerunApproval).
   * Langkah: bila busy atau tanpa approvalId, keluar -> busy true, error "" -> rerunApproval -> galat: pesan describeRerunError, busy false,
   * berhenti -> sukses: busy false, rerunStarted true, onRerun?.(id) (induk menandai kartu pending dan polling). `?.()` = panggil hanya bila fungsinya ada.
   * Kalau diubah: bila setRerunStarted(true) dihapus, tombol tetap aktif dan pengguna bisa mengantre dua kali.
   */
  async function rerun() {
    if (busy || !approvalId) return;
    setBusy(true);
    setError("");
    try {
      await rerunApproval(approvalId);
    } catch (err) {
      setError(describeRerunError(err));
      setBusy(false);
      return;
    }
    setBusy(false);
    setRerunStarted(true);
    onRerun?.(approvalId);
  }

  const letterButtonLabel = copied === "letter" ? COPIED_TEXT : COPY_LETTER_LABEL;
  // ---- Struktur JSX di bawah ----
  // <section> berbingkai (aria-labelledby = nama bagian dari judul) berisi berurutan:
  //   1. Judul MANUAL_HEADING dengan ikon, lalu penjelasan state.text (alasan agen berhenti) dan MANUAL_STEPS_TEXT.
  //   2. Baris tombol: cabang `url ? tautan "Buka formulir lowongan" : teks "alamat tidak tersimpan"`, lalu tiga cabang surat
  //      (ada surat -> tombol "Salin cover letter"; sedang dimuat -> spinner; gagal/kosong -> teks tidak tersedia; selain itu tidak ada).
  //      Tautan memakai target="_blank" rel="noopener noreferrer" agar tab baru tidak bisa mengakses halaman asal (window.opener).
  //   3. `fields.length > 0 && <details>`: bagian lipat "Salin isian agen (N)" berisi daftar isian (`fields.map` = @foreach; key unik per baris) dengan
  //      label, jenis, nilai tampil, dan tombol "Salin" bila ada nilai yang bisa ditempel.
  //   4. Teks sr-only role="status" (hanya untuk pembaca layar) yang mengumumkan "Tersalin".
  //   5. Kotak kuning bila copyError (dengan <textarea> berisi surat agar bisa disalin manual).
  //   6. Catatan hijau rerunStarted, kotak merah error.
  //   7. Tombol coba lagi: hanya bila ada approvalId dan state.canRerun; dimatikan saat busy atau rerunStarted.
  // Pola `{kondisi && <X/>}` = tampilkan X hanya bila kondisi benar (@if); `{a ? <A/> : <B/>}` = if/else; `key` wajib unik pada elemen hasil map.
  return (
    <section aria-labelledby={headingId} className={`${className} rounded-xl border-2 border-black/[8%] bg-white px-3 py-2.5`}>
      <h4 id={headingId} className="inline-flex items-center gap-2 text-xs font-semibold">
        <Send className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" /> {MANUAL_HEADING}
      </h4>
      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{state.text}</p>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{MANUAL_STEPS_TEXT}</p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {url ? (
          <a href={url} target="_blank" rel="noopener noreferrer" className={PRIMARY}>
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            {OPEN_FORM_LABEL}
            <span className="sr-only"> (terbuka di tab baru)</span>
          </a>
        ) : (
          <p className="text-xs text-muted-foreground">{NO_JOB_URL_TEXT}</p>
        )}
        {letterText ? (
          <button type="button" onClick={() => copy("letter", letterText)} className={OUTLINE}>
            {copied === "letter" ? <Check className="h-4 w-4 text-green-700" aria-hidden="true" /> : <FileText className="h-4 w-4" aria-hidden="true" />}
            {letterButtonLabel}
          </button>
        ) : loadCoverLetter && letter.phase === "loading" ? (
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> {LETTER_LOADING_TEXT}
          </span>
        ) : letter.phase === "error" || (letter.phase === "ready" && !letterText) ? (
          <span className="text-xs text-muted-foreground">{LETTER_UNAVAILABLE_TEXT}</span>
        ) : null}
      </div>

      {fields.length > 0 && (
        <details className="mt-3 rounded-lg border-2 border-black/[8%] px-3 py-2">
          <summary className="cursor-pointer py-3.5 text-xs font-semibold">
            {COPY_PANEL_LABEL} ({fields.length})
          </summary>
          <ul className="space-y-1.5 pb-1">
            {fields.map((f) => (
              <li key={f.key} className="flex items-center justify-between gap-2 border-t border-black/[6%] pt-1.5 first:border-t-0 first:pt-0">
                <div className="min-w-0 text-xs">
                  <p className="break-words font-semibold">
                    {f.label} <span className="font-normal text-muted-foreground">({f.kind})</span>
                  </p>
                  {/* STATUS BL-026: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/agentEvidence.test.ts) | E2E BELUM */}
                  <p className="whitespace-pre-line break-words text-muted-foreground">{f.shown}</p>
                </div>
                {f.copy && (
                  <button
                    type="button"
                    onClick={() => copy(f.key, f.copy as string)}
                    aria-label={copied === f.key ? `${COPIED_TEXT}: ${f.label}` : `Salin isian ${f.label}`}
                    className={COPY_BUTTON}
                  >
                    {copied === f.key ? <Check className="h-3.5 w-3.5 text-green-700" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                    {copied === f.key ? COPIED_TEXT : "Salin"}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}

      <p role="status" aria-live="polite" className="sr-only">
        {copied ? COPIED_TEXT : ""}
      </p>
      {copyError && (
        <div role="alert" className="mt-2 rounded-lg border-2 border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
          <p>{copyError}</p>
          {letterText && (
            <textarea
              readOnly
              rows={6}
              value={letterText}
              aria-label="Teks cover letter"
              onFocus={(e) => e.currentTarget.select()}
              className="mt-2 w-full rounded-lg border-2 border-black/[10%] bg-white p-2 text-base md:text-sm"
            />
          )}
        </div>
      )}

      {rerunStarted && (
        <p role="status" className="mt-3 flex items-start gap-1.5 rounded-lg border-2 border-green-300 bg-green-50 p-2 text-xs font-semibold text-green-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {RERUN_NOTE_TEXT}
        </p>
      )}

      {error && (
        <p role="alert" className="mt-3 rounded-lg border-2 border-red-100 bg-red-50 p-2 text-xs text-red-700">
          {error}
        </p>
      )}

      {approvalId && state.canRerun && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" onClick={rerun} disabled={busy || rerunStarted} aria-busy={busy} className={OUTLINE}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RotateCcw className="h-4 w-4" aria-hidden="true" />}
            {busy ? RERUN_BUSY_LABEL : RERUN_LABEL}
          </button>
        </div>
      )}
    </section>
  );
}

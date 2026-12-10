/**
 * ============================================================================================
 * OutcomeActions.tsx : deretan tombol tindakan pada kartu persetujuan ("jangan ada status buntu")
 * ============================================================================================
 *
 * PERAN FILE
 * Setiap kartu di halaman /approvals (dan satu panel di /applications) punya status yang berbeda: menunggu giliran,
 * terisi tetapi belum terkirim, kirim belum terkonfirmasi, kedaluwarsa, dan seterusnya. Komponen ini menggambar
 * tombol yang relevan untuk status itu: "Sudah terkirim", "Belum terkirim, ulangi", "Tutup", "Coba lagi",
 * "Lanjutkan di ekstensi", "Buka formulir lowongan", "Muat ulang status", dan sebagainya. Aturan "tombol apa yang
 * muncul" TIDAK ada di sini; komponen ini hanya memanggil cardActions() lalu menggambar hasilnya dan menjalankan
 * panggilan API untuk tiap tombol. Tujuannya agar pengguna tidak pernah menemui kartu yang buntu tanpa jalan keluar.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipakai oleh src/routes/approvals.tsx (tiap kartu, sesudah status agen terbaca) dan
 *     src/routes/applications.tsx (panel detail lamaran yang kirimnya belum terkonfirmasi atau "Perlu dicek").
 *   - Daftar tombol: cardActions di src/lib/selfFillActions.ts, yang membungkus panelActions di
 *     src/lib/outcomeActions.ts (satu `switch` besar per tahap kartu, tipe ApprovalStage di src/lib/approvalTabs.ts).
 *   - Teks tombol dan pesan: ACTION_LABEL, OUTCOME_TOAST, CONFIRM_* di src/lib/outcomeActions.ts.
 *   - Panggilan API lewat src/services/automationApi.ts ke backend Fastify:
 *       Sudah terkirim         -> POST /api/approvals/:id/mark-sent
 *       Belum terkirim, ulangi -> POST /api/approvals/:id/not-sent  (membuat persetujuan baru, tidak mengirim apa pun)
 *       Tutup                  -> POST /api/approvals/:id/close
 *       Coba lagi              -> POST /api/approvals/:id/rerun     (lewat rerunApproval di formAnswerService.ts)
 *       Lanjutkan di ekstensi  -> POST /api/approvals/:id/extension-consent
 *   - Sesudah backend menerima, komponen memanggil onChanged(jenis) agar halaman induk memuat ulang datanya.
 *
 * ANALOGI LARAVEL
 *   Mirip satu partial Blade yang memuat tombol aksi sebuah baris tabel, di mana @can/@if (policy) menentukan tombol
 *   mana yang muncul: policy-nya adalah cardActions dan panelActions, komponen ini hanya @foreach dan form POST-nya.
 *   Browser tidak langsung menulis ke database karena tabel approval_requests, application_logs, dan ai_applications
 *   hanya boleh ditulis backend (seperti controller yang memegang semua `update()`), browser hanya membaca.
 *
 * DAFTAR ISI
 *   - OutcomeChange        : tipe string yang dilaporkan ke induk lewat onChanged.
 *   - Props                : data dan callback dari induk.
 *   - BTN / PRIMARY / OUTLINE : kelas Tailwind tombol.
 *   - ICON                 : peta id tindakan -> ikon.
 *   - OutcomeActions       : komponen utama; state, tiga handler (runOutcome, runRerun, runExtension), fungsi render per tombol.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   1. "Kenapa 'Sudah terkirim' minta konfirmasi tetapi 'Tutup' tidak?"
 *      Dua tombol pertama adalah pernyataan tentang dunia nyata (pengguna menyatakan lamaran sudah/belum terkirim),
 *      jadi diminta satu konfirmasi. Teks konfirmasinya menyebut bahwa catatan itu konfirmasi pengguna, bukan dari situs
 *      lowongan. "Tutup" hanya memindahkan kartu ke Riwayat, tidak menyatakan apa pun tentang pengiriman.
 *   2. "Apa yang terjadi kalau tombol diklik dua kali atau dari dua tab?"
 *      Di browser, `busy` mencegah klik ganda. Bila backend menjawab 409 already_resolved atau already_sent,
 *      describeOutcomeError menandainya alreadyDone dan komponen hanya memuat ulang (toast info), bukan menampilkan galat.
 *   3. "Siapa yang menentukan tombol apa yang tampil?"
 *      Bukan komponen ini. Fungsi murni panelActions di src/lib/outcomeActions.ts, dan tes penjaganya
 *      (tests/statusActions.test.ts) memastikan setiap tahap kartu punya minimal satu tindakan.
 *   4. "Kenapa `if (actions.length === 0) return null` ada SETELAH useSavedAnswers?"
 *      Aturan Hooks: hook harus dipanggil dalam urutan dan jumlah yang sama di tiap render, jadi return dini hanya boleh
 *      sesudah semua hook.
 */

// React = pustaka UI. useState = variabel milik komponen; setX(nilai) menyimpan nilai baru DAN memicu render ulang
// (fungsi komponen dipanggil lagi, hasil JSX dibandingkan dengan yang lama, hanya selisihnya yang diubah di browser).
// Analogi: variabel di Livewire yang kalau berubah membuat Blade tergambar ulang.
import { useState } from "react";
// TanStack Router = pustaka routing SPA. <Link to="/jobs"> ~ <a href="{{ route('jobs') }}"> di Blade, tetapi berpindah halaman
// tanpa memuat ulang seluruh halaman.
import { Link } from "@tanstack/react-router";
// sonner = pustaka toast (notifikasi kecil yang muncul sebentar). toast.success/info ~ session()->flash() di Laravel, tampil seketika.
import { toast } from "sonner";
// lucide-react = pustaka ikon SVG; tiap ikon adalah komponen. `History as HistoryIcon` mengganti nama impor agar tidak bentrok dengan
// objek global `History` milik browser.
import {
  CheckCircle2, ExternalLink, Loader2, RefreshCw, RotateCcw, Send, XCircle, Chrome, Mail, FileSearch, History as HistoryIcon, ShieldCheck, // ikon tiap tindakan; dipasangkan ke id tindakan di konstanta ICON
// Akhir impor dari "lucide-react".
} from "lucide-react";
// automationApi = kumpulan fungsi pemanggil backend Fastify (src/services/automationApi.ts), mirip kelas Service yang memanggil route
// API Laravel. Alias "@/" = folder src/. Dipakai: markApprovalSent, reportApprovalNotSent, closeApproval, grantExtensionConsent.
import { automationApi } from "@/services/automationApi";
// rerunApproval(id) = POST /api/approvals/:id/rerun (antre ulang tugas agen). describeRerunError = status HTTP -> pesan Indonesia.
import { describeRerunError, rerunApproval } from "@/services/formAnswerService";
// describeConsentError(err) = galat POST /extension-consent -> { alreadyActive, message }. alreadyActive true bila tugas ekstensi sudah jalan (409).
import { describeConsentError } from "@/lib/extensionConsent";
// useSavedAnswers = custom hook yang memuat jawaban tersimpan pengguna dari tabel user_form_answers (src/hooks/useSavedAnswers.ts).
import { useSavedAnswers } from "@/hooks/useSavedAnswers";
// questionsToAnswer(row)       : pertanyaan formulir yang belum terjawab (dari log agen).
// answeredButStillAsked(...)   : subset pertanyaan yang SUDAH punya jawaban tersimpan tetapi masih dilaporkan belum terjawab oleh agen.
import { answeredButStillAsked, questionsToAnswer } from "@/lib/formQuestions";
// safeJobUrl(teks) = mengembalikan URL hanya bila http(s) dan wajar panjangnya; selain itu null. Mencegah tautan berbahaya (misalnya javascript:).
import { safeJobUrl } from "@/lib/manualSubmit";
// cardActions(input) = daftar id tindakan yang digambar kartu (panelActions ditambah "Sudah terkirim" bila pengguna harus melengkapi sendiri).
import { cardActions } from "@/lib/selfFillActions";
// AgentApplyRow = gabungan baris antrean + log percobaan agen untuk satu persetujuan. isAgentApplyActive = tugas masih pending/processing/menunggu.
import { isAgentApplyActive, type AgentApplyRow } from "@/lib/agentApplyStatus";
// ApprovalStage = 16 tahap kartu (review, checking, not_started, fill_yourself, send_by_email, processing, needs_action, filled_not_sent,
// unverified, test_mode, failed_retry, sent, rejected, expired, replaced, closed). `import type` = hanya tipe, hilang saat build.
import type { ApprovalStage } from "@/lib/approvalTabs";
// Dari src/lib/outcomeActions.ts (teks dan fungsi murni):
//  - ACTION_LABEL            : id tindakan -> teks tombol.
//  - CONFIRM_*_LABEL/NOTE    : teks kotak konfirmasi.
//  - OUTCOME_BUSY_LABEL, OUTCOME_TOAST, OUTCOME_INTRO, RETRY_FRESH_NOTE : teks proses, toast sukses, pengantar, catatan.
//  - describeOutcomeError    : galat API -> { alreadyDone, message }.
//  - offersOutcomeChoice     : kartu ini perlu tiga pilihan (terkirim / ulangi / tutup).
//  - outcomeIntroKind        : memilih kalimat pengantar yang cocok.
//  - terminalExplanation     : penjelasan satu kalimat untuk tahap riwayat tertentu.
//  - type StatusActionId     : union string id tindakan ("confirm_sent", "close", "rerun", ...).
import {
  ACTION_LABEL, // id tindakan menjadi teks tombol
  CONFIRM_CANCEL_LABEL, // label tombol Batal di kotak konfirmasi
  CONFIRM_SENT_NOTE, // catatan konfirmasi Sudah terkirim
  CONFIRM_YES_LABEL, // label tombol Ya di kotak konfirmasi
  OUTCOME_BUSY_LABEL, // label saat proses berjalan
  OUTCOME_INTRO, // kalimat pengantar tiga pilihan
  OUTCOME_TOAST, // teks toast sukses per tindakan
  RETRY_FRESH_NOTE, // catatan konfirmasi ulangi dari awal
  describeOutcomeError, // galat API menjadi { alreadyDone, message }
  offersOutcomeChoice, // apakah kartu perlu tiga pilihan
  outcomeIntroKind, // memilih kalimat pengantar yang cocok
  terminalExplanation, // penjelasan satu kalimat untuk tahap riwayat
  type StatusActionId, // tipe id tindakan
// Akhir impor dari "@/lib/outcomeActions".
} from "@/lib/outcomeActions";

/**
 * Jenis perubahan yang dilaporkan ke induk lewat onChanged. Tipe "union literal": nilainya hanya boleh salah satu string ini
 * (compiler menolak string lain). Induk (routes/approvals.tsx, handleOutcomeChanged) memakainya untuk: memulai polling lebih rapat,
 * menandai kartu "pending" (rerun) atau menunggu ekstensi (continue_extension), pindah ke tab Menunggu (retry_fresh),
 * memindahkan kartu ke Riwayat secara lokal (confirm_sent, close), lalu memuat ulang daftar dari database.
 */
export type OutcomeChange = "confirm_sent" | "retry_fresh" | "close" | "rerun" | "continue_extension" | "refresh";

/**
 * Props dari induk.
 *  - approvalId     : id baris approval_requests.
 *  - stage          : tahap kartu (menentukan tombol); dihitung induk dari data (src/lib/approvalTabs.ts).
 *  - approvalStatus : status persetujuan; hanya "approved" yang boleh dikonfirmasi, diulang, atau ditutup.
 *  - row            : status agen (boleh null).
 *  - jobUrl, platform : tautan dan platform lowongan, untuk "Buka formulir lowongan" dan keputusan memakai ekstensi.
 *  - onChanged, onShowPending, className : lihat komentar masing-masing.
 * Tanda `?` = prop opsional. `void | Promise<void>` = callback boleh sinkron atau async; komponen memakai `await` agar keduanya aman.
 */
interface Props {
  approvalId: string; // id persetujuan yang dikenai tindakan
  stage: ApprovalStage; // tahap kartu; menentukan tombol apa yang tampil
  approvalStatus?: string | null; // status persetujuan dari server
  row?: AgentApplyRow | null; // percobaan agen terbaru (log dan antrean)
  jobUrl?: string | null; // alamat lowongan untuk tombol Buka formulir lowongan
  platform?: string | null; // sumber lowongan
  /** Backend menerima tindakan (atau tindakan itu sudah beres di tempat lain): halaman memuat ulang datanya. */
  onChanged: (change: OutcomeChange) => void | Promise<void>;
  /** "Lihat persetujuan baru": pindah ke tab Menunggu. */
  onShowPending?: () => void;
  className?: string; // kelas luar; bawaan mt-3
}

// Tiga string kelas Tailwind (gaya ditulis di atribut class): BTN dasar tombol (min-h-11 = tinggi sentuh 44 px, disabled: meredupkan
// saat mati), PRIMARY biru terisi untuk tindakan utama, OUTLINE putih berbingkai untuk tindakan sekunder.
// Template literal `${BTN} ...` menyisipkan BTN ke teks lain.
const BTN = "inline-flex min-h-11 items-center gap-1.5 rounded-lg border-2 px-4 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60";
const PRIMARY = `${BTN} border-[#0A5BE0] bg-[#0A5BE0] text-white hover:bg-[#0256d3]`; // tindakan utama: biru terisi
const OUTLINE = `${BTN} border-[#999999] bg-white hover:bg-black/[4%]`; // tindakan sekunder: putih berbingkai

// Peta id tindakan -> komponen ikon. `Record<K, V>` = objek yang kuncinya persis semua nilai K: bila StatusActionId bertambah
// satu id tetapi ICON lupa diisi, TypeScript menolak build. `typeof Send` = "tipe yang sama dengan komponen ikon Send"
// (semua ikon lucide berbagi tipe itu).
const ICON: Record<StatusActionId, typeof Send> = {
  review: ShieldCheck, // tombol Periksa (digambar komponen lain)
  confirm_sent: CheckCircle2, // Sudah terkirim
  retry_fresh: RotateCcw, // Belum terkirim, ulangi
  open_form: ExternalLink, // Buka formulir lowongan
  close: XCircle, // Tutup
  rerun: RotateCcw, // Coba lagi
  continue_extension: Chrome, // Lanjutkan di ekstensi
  refresh: RefreshCw, // Muat ulang status
  email_panel: Mail, // panel Kirim lewat Email (digambar komponen lain)
  view_application: FileSearch, // Lihat di Lamaran Saya
  reapply: Send, // Ajukan lagi dari Lowongan
  view_new_approval: HistoryIcon, // Lihat persetujuan baru
};

/**
 * Komponen utama (default export). (Deskripsi singkat tiga pilihan dan endpoint-nya dari penulis awal ada di blok komentar tepat di bawah.)
 *
 * Alur tiap render:
 *   1. Siapkan tiga state (confirming, busy, error).
 *   2. Tentukan `checkAnswered` lalu panggil useSavedAnswers (hook). answeredKeys = kunci pertanyaan yang sudah dijawab tetapi
 *      masih ditanyakan agen.
 *   3. cardActions(...) -> daftar id tombol. Bila kosong, return null (kartu ini punya komponen sendiri, misalnya tombol "Periksa").
 *   4. Hitung choice (tiga pilihan?), explanation (teks untuk tahap riwayat), url (tautan lowongan aman).
 *   5. Gambar <section> berisi penjelasan, pengantar, deretan tombol (actions.map(render)), kotak konfirmasi, dan galat.
 *
 * Efek samping: tiga handler memanggil API backend (menulis status persetujuan/lamaran di server) dan menampilkan toast.
 *
 * Kalau diubah: bila `if (busy) return;` di handler dihapus, klik ganda mengirim dua permintaan ke backend; bila
 * `if (actions.length === 0) return null;` dipindah ke atas useSavedAnswers, urutan hook berubah antar render dan React melempar galat.
 */
/**
 * Tindakan di kartu persetujuan, supaya tidak ada status buntu (keputusan Hans, 26 November 2026). Isinya persis daftar
 * `panelActions` (lib/outcomeActions.ts). Hasil kirim yang tidak pasti punya tiga pilihan, semuanya lewat backend karena
 * browser tidak boleh menulis approval_requests, application_logs, atau ai_applications:
 *   Sudah terkirim            -> POST /api/approvals/:id/mark-sent (ditandai konfirmasi pengguna, bukan konfirmasi sistem)
 *   Belum terkirim, ulangi    -> POST /api/approvals/:id/not-sent (persetujuan baru, tanpa kirim apa pun)
 *   Tutup                     -> POST /api/approvals/:id/close
 * "Sudah terkirim" dan "Belum terkirim, ulangi" meminta satu konfirmasi karena keduanya pernyataan tentang dunia nyata.
 */
export default function OutcomeActions({ approvalId, stage, approvalStatus, row, jobUrl, platform, onChanged, onShowPending, className = "mt-3" }: Props) {
  // ---- State ----
  // `useState<A | B | null>(null)` = generics: menyebut tipe nilai state agar compiler tahu persisnya (tanpa ini tipenya hanya "null").
  // confirming : tombol konfirmasi yang sedang terbuka ("confirm_sent" atau "retry_fresh"), atau null bila tidak ada.
  const [confirming, setConfirming] = useState<"confirm_sent" | "retry_fresh" | null>(null);
  // busy       : id tindakan yang sedang diproses (null = tidak ada). Dipakai mematikan semua tombol, menampilkan spinner pada tombol
  //              yang sedang berjalan, dan menolak klik ganda.
  const [busy, setBusy] = useState<StatusActionId | null>(null);
  // error      : pesan galat terakhir untuk pengguna ("" = tidak ada; kotak merahnya tidak digambar).
  const [error, setError] = useState("");

  // ---- Mengenali pertanyaan yang sudah dijawab tetapi masih ditanyakan agen ----
  // checkAnswered : hanya perlu memuat jawaban tersimpan bila kartu menuntut tindakan (needs_action), persetujuan approved, agen tidak
  // sedang bekerja, dan masih ada pertanyaan terbuka. Kondisi digabung dengan && (semua harus benar). Bila false, hook tidak memuat apa pun.
  // Log Ekstensi Browser lama (sebelum kirim otomatis) yang pertanyaannya sudah dijawab tetapi tidak bisa diisi:
  // AgentQuestions tidak lagi menampilkan kolom jawaban, jadi panel memberi "Lanjutkan di ekstensi" dan "Tutup".
  // STATUS UAT-067: DIPERBAIKI 2026-12-05 | unit+integrasi LOLOS (tests/uat067WorkerAnsweredKeys.test.ts) | E2E BELUM
  // Log worker juga: AgentQuestions menyembunyikan kolom jawaban untuk pertanyaan yang sudah terjawab di kedua kanal.
  const checkAnswered = stage === "needs_action" && approvalStatus === "approved" && !isAgentApplyActive(row) && questionsToAnswer(row).length > 0;
  // useSavedAnswers(aktif, kunciMuatUlang): memuat tabel user_form_answers (SELECT ... ORDER BY updated_at DESC LIMIT 500, difilter RLS
  // untuk pengguna sendiri). Kunci "<id>|<waktu log>" membuat data dimuat ulang per percobaan agen, bukan terbawa dari percobaan lama.
  // Hook TIDAK boleh dipanggil bersyarat, karena itu syaratnya diteruskan sebagai argumen pertama, bukan dengan membungkus pemanggilan dalam if.
  const saved = useSavedAnswers(checkAnswered, `${approvalId}|${row?.logged_at ?? ""}`);
  // answeredKeys : himpunan (Set) kunci pertanyaan yang jawabannya sudah tersimpan sebelum percobaan terbaru tetapi tetap dilaporkan belum
  // terisi. null bila belum perlu dicek. cardActions memakainya untuk memutuskan apakah kartu ini tidak punya kolom jawaban lagi sehingga
  // perlu tombol jalan keluar ("Lanjutkan di ekstensi", "Tutup").
  const answeredKeys = checkAnswered ? answeredButStillAsked(questionsToAnswer(row), saved.rows, { approvalId, ranAt: row?.logged_at }) : null;

  // actions : array id tindakan berurutan, mis. ["rerun", "confirm_sent", "open_form", "close"]. Urutan di array = urutan tombol di layar.
  // STATUS UAT-055: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat055ElevenLabsCard.test.ts) | E2E BELUM
  // cardActions = panelActions + Sudah terkirim bila kartu menyuruh pengguna melengkapi sendiri di tab lowongan.
  const actions = cardActions({ stage, approvalStatus, row, jobUrl, platform, answeredKeys });
  // Return dini SETELAH semua hook. Array kosong artinya kartu ini tidak memakai komponen ini (mis. tahap "review" punya tombol Periksa sendiri).
  if (actions.length === 0) return null;
  // choice : true bila kartu ini meminta pengguna memilih nasib lamarannya (kirim belum terkonfirmasi, kode keamanan tidak masuk,
  // kedaluwarsa tanpa kejelasan, atau lowongan yang hanya bisa dilamar di luar Applify). Mengubah warna panel jadi kuning dan menambah kalimat pengantar.
  const choice = offersOutcomeChoice({ stage, approvalStatus, row });
  const explanation = terminalExplanation(stage, approvalStatus); // kalimat penjelasan untuk tahap riwayat, atau null
  // url : tautan formulir lowongan yang sudah disaring (http/https saja), atau null sehingga tombol "Buka formulir lowongan" tidak digambar.
  const url = safeJobUrl(jobUrl);

  /**
   * Menjalankan salah satu dari tiga tindakan yang menulis ke server: tandai terkirim, ulangi, atau tutup.
   *
   * @param kind  "confirm_sent" | "retry_fresh" | "close".
   *
   * Langkah: (1) bila busy, keluar (anti klik ganda); (2) setBusy(kind), setError(""); (3) panggil API yang cocok (rantai if / else if /
   * else): markApprovalSent -> POST .../mark-sent, reportApprovalNotSent -> POST .../not-sent, closeApproval -> POST .../close;
   * (4) sukses: toast sukses, tutup kotak konfirmasi, `await onChanged(kind)` agar induk memuat ulang; (5) galat: describeOutcomeError;
   * bila alreadyDone (409 already_resolved atau already_sent: tindakan sudah beres di tab lain atau klik ganda) tampilkan toast info lalu
   * minta induk memuat ulang ("refresh"), BUKAN galat; selain itu tampilkan pesan galat; (6) finally: busy kembali null.
   *
   * Catatan perilaku: `await onChanged(kind)` berada di dalam `try`. Bila callback induk (pemuatan ulang data) melempar galat, galat itu juga masuk
   * `catch` dan pengguna melihat pesan "Tindakan belum bisa diproses. Data lamaranmu tidak berubah", padahal tindakannya sudah diterima
   * server. Alasan pastinya tidak tercatat di kode; kemungkinan karena callback induk dianggap tidak melempar.
   *
   * Kalau diubah: menghapus cabang `alreadyDone` membuat klik ganda/tab lain menampilkan galat merah padahal hasilnya sudah benar;
   * menaruh `setConfirming(null)` sebelum API membuat kotak konfirmasi menghilang walau API gagal.
   */
  async function runOutcome(kind: "confirm_sent" | "retry_fresh" | "close") {
    if (busy) return; // tolak klik ganda: sudah ada tindakan yang berjalan
    setBusy(kind); // tandai tindakan ini berjalan (mematikan tombol lain)
    setError(""); // hapus galat lama
    try { // galat dari backend ditangkap di catch
      // Rantai satu baris: `if ... else if ... else` tanpa kurung kurawal. `await` menunggu Promise panggilan jaringan selesai; galat apa pun
      // dilempar ke `catch` di bawah.
      if (kind === "confirm_sent") await automationApi.markApprovalSent(approvalId);
      else if (kind === "retry_fresh") await automationApi.reportApprovalNotSent(approvalId); // Belum terkirim, ulangi: laporkan ke backend
      else await automationApi.closeApproval(approvalId); // Tutup: tutup persetujuan di backend
      toast.success(OUTCOME_TOAST[kind]); // pesan sukses sesuai tindakan
      setConfirming(null); // tutup kotak konfirmasi
      await onChanged(kind); // minta induk memuat ulang data
    } catch (err) { // galat dari backend
      // failure = { alreadyDone: boolean, message: string }. Argumen kedua = kalimat cadangan bila galat tidak dikenali.
      const failure = describeOutcomeError(err, "Tindakan belum bisa diproses. Data lamaranmu tidak berubah. Coba lagi sebentar lagi.");
      if (failure.alreadyDone) { // sudah beres di tempat lain
        // Sudah beres di tempat lain (klik ganda atau tab lain): bukan galat, muat ulang saja.
        toast.info(failure.message);
        setConfirming(null); // tutup kotak konfirmasi
        await onChanged("refresh"); // muat ulang data
      } else { // galat sungguhan
        setError(failure.message); // tampilkan di kotak merah
      }
    // `finally` selalu jalan, sukses maupun gagal: memastikan tombol tidak tersangkut dalam keadaan "memproses".
    } finally {
      setBusy(null); // lepaskan penanda sibuk
    }
  }

  /**
   * Tombol "Coba lagi": antre ulang tugas agen untuk persetujuan yang sama (POST /api/approvals/:id/rerun lewat rerunApproval).
   * Langkah: anti klik ganda -> setBusy("rerun") -> rerunApproval -> toast sukses -> await onChanged("rerun") (induk menandai kartu
   * "pending" dan polling) -> finally busy null. Galat memakai describeRerunError (404, 409, 410, 422, 429, ...).
   * Kalau diubah: mengganti onChanged("rerun") menjadi "refresh" membuat induk hanya memuat ulang, tanpa menandai kartu menunggu agen.
   */
  async function runRerun() {
    if (busy) return; // tolak klik ganda
    setBusy("rerun"); // tandai sibuk
    setError(""); // hapus galat lama
    try { // galat ditangkap di catch
      await rerunApproval(approvalId); // POST /api/approvals/:id/rerun
      toast.success("Agen berjalan lagi. Statusnya muncul di kartu ini."); // beri tahu pengguna
      await onChanged("rerun"); // minta induk memuat ulang data
    } catch (err) { // galat dari backend
      setError(describeRerunError(err)); // pesan Indonesia dari status HTTP
    } finally { // selalu dijalankan
      setBusy(null); // lepaskan penanda sibuk
    }
  }

  /**
   * Tombol "Lanjutkan di ekstensi": memberi izin agar Ekstensi Browser melanjutkan pengisian di tab lowongan
   * (POST /api/approvals/:id/extension-consent lewat grantExtensionConsent). Backend mengantre tugas `extension_apply`.
   * Langkah: anti klik ganda -> setBusy("continue_extension") -> grantExtensionConsent -> toast sukses -> onChanged("continue_extension").
   * Galat: describeConsentError mengembalikan { alreadyActive, message }; alreadyActive (409: tugas ekstensi sudah jalan) -> toast info +
   * onChanged("refresh"), bukan galat; selain itu pesan galat merah.
   * Kalau diubah: bila cabang alreadyActive dihapus, klik ganda memunculkan galat padahal ekstensi sudah menerima tugas.
   */
  async function runExtension() {
    if (busy) return; // tolak klik ganda
    setBusy("continue_extension"); // tandai sibuk
    setError(""); // hapus galat lama
    try { // galat ditangkap di catch
      await automationApi.grantExtensionConsent(approvalId); // beri izin ekstensi melanjutkan di situs lowongan
      toast.success("Ekstensi akan membuka situs lowongan di tab baru. Lanjutkan pengisian di sana."); // beri tahu pengguna
      await onChanged("continue_extension"); // minta induk memuat ulang data
    } catch (err) { // galat dari backend
      const failure = describeConsentError(err); // hasil: { alreadyActive, message }
      if (failure.alreadyActive) { // izin sudah aktif: bukan galat
        toast.info(failure.message); // beri tahu pengguna
        await onChanged("refresh"); // muat ulang data
      } else { // galat sungguhan
        setError(failure.message); // tampilkan di kotak merah
      }
    } finally { // selalu dijalankan
      setBusy(null); // lepaskan penanda sibuk
    }
  }

  /**
   * Menggambar SATU tombol untuk satu id tindakan. Dipanggil lewat `actions.map(render)` di bawah (map memanggil render(id, index, array),
   * tetapi hanya argumen pertama yang dipakai). Tiap elemen hasil diberi `key={id}` agar React bisa melacak daftar dengan benar,
   * dan `data-testid` agar tes otomatis (Playwright) bisa menemukan tombolnya.
   *
   * Variabel umum: Icon (komponen ikon dari ICON), label (teks), isBusy (tindakan ini yang sedang jalan), icon (spinner bila isBusy, kalau tidak ikon biasa).
   * `switch (id)` memetakan id ke elemen: tautan (Link / <a>) untuk navigasi, tombol untuk aksi. Karena StatusActionId union tertutup dan semua
   * kasus ditangani, TypeScript tahu fungsi ini selalu mengembalikan sesuatu.
   */
  function render(id: StatusActionId) {
    // Huruf awal besar wajib: JSX hanya menganggap nama berawalan huruf besar sebagai komponen (<Icon />), huruf kecil dianggap tag HTML.
    const Icon = ICON[id];
    const label = ACTION_LABEL[id]; // teks tombol untuk id ini
    const isBusy = busy === id; // true bila tombol ini yang sedang diproses
    // Operator ternary `kondisi ? A : B`: spinner berputar saat tombol ini sedang memproses, kalau tidak ikon normal. aria-hidden menyembunyikan ikon dari pembaca layar.
    const icon = isBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Icon className="h-4 w-4" aria-hidden="true" />;
    switch (id) { // satu cabang per id tindakan
      // "review" (tombol Periksa) dan "email_panel" (panel Kirim lewat Email) digambar komponen lain (routes/approvals.tsx dan EmailApplyPanel.tsx);
      // di sini sengaja tidak menghasilkan apa pun.
      case "review":
      case "email_panel":
        return null; // tombol Periksa dan panel Email digambar komponen lain
      // "Buka formulir lowongan": tautan <a> ke situs lowongan. target="_blank" membuka tab baru; rel="noopener noreferrer" mencegah halaman tujuan
      // mengakses window.opener (celah keamanan klasik). <span className="sr-only"> hanya terbaca pembaca layar. Tidak digambar bila url null.
      case "open_form":
        return url ? (
          // Tautan (key unik untuk React; kelas Tailwind).
          <a key={id} data-testid={`action-${id}`} href={url} target="_blank" rel="noopener noreferrer" className={OUTLINE}>
            {icon}
            {label}
            {/* Teks sebaris (kelas Tailwind). */}
            <span className="sr-only"> (terbuka di tab baru)</span>
          </a>
        ) : null;
      // "Ajukan lagi dari Lowongan": navigasi SPA ke /jobs (Link dari TanStack Router).
      case "reapply":
        // Mulai mengembalikan tampilan (JSX).
        return (
          // Tautan router (key unik untuk React; kelas Tailwind).
          <Link key={id} data-testid={`action-${id}`} to="/jobs" className={OUTLINE}>
            {icon}
            {label}
          </Link>
        );
      // "Lihat di Lamaran Saya": navigasi SPA ke /applications.
      case "view_application":
        // Mulai mengembalikan tampilan (JSX).
        return (
          // Tautan router (key unik untuk React; kelas Tailwind).
          <Link key={id} data-testid={`action-${id}`} to="/applications" className={OUTLINE}>
            {icon}
            {label}
          </Link>
        );
      // "Lihat persetujuan baru": memanggil onShowPending?.() agar induk pindah ke tab Menunggu. `?.()` = panggil hanya bila fungsinya ada.
      case "view_new_approval":
        // Mulai mengembalikan tampilan (JSX).
        return (
          // Tombol (key unik untuk React; bisa diklik; kelas Tailwind).
          <button key={id} type="button" data-testid={`action-${id}`} onClick={() => onShowPending?.()} className={OUTLINE}>
            {icon}
            {label}
          </button>
        );
      // "Sudah terkirim" dan "Belum terkirim, ulangi": dua id berbagi satu blok. Klik TIDAK memanggil API; ia membuka/menutup kotak konfirmasi
      // (setConfirming(confirming === id ? null : id): klik kedua pada tombol yang sama menutupnya). aria-expanded memberi tahu pembaca layar.
      // Tombol yang sedang terbuka berwarna PRIMARY. API baru dipanggil dari tombol "Ya" di kotak konfirmasi (runOutcome).
      case "confirm_sent":
      case "retry_fresh":
        // Mulai mengembalikan tampilan (JSX).
        return (
          // Tombol.
          <button
            // key unik penanda elemen daftar untuk React.
            key={id}
            // Jenis button (bukan submit form).
            type="button"
            // Penanda untuk tes otomatis.
            data-testid={`action-${id}`}
            // Mati bila: busy !== null.
            disabled={busy !== null}
            // Atribut aksesibilitas untuk pembaca layar.
            aria-expanded={confirming === id}
            // Saat diklik: () => { setError(""); setConfirming(confirming === id ?....
            onClick={() => { setError(""); setConfirming(confirming === id ? null : id); }}
            // Kelas tampilan (Tailwind CSS).
            className={confirming === id ? PRIMARY : OUTLINE}
          >
            {icon}
            {label}
          </button>
        );
      // "Tutup": langsung runOutcome("close") tanpa konfirmasi (tidak menyatakan apa pun tentang pengiriman); hanya memindahkan kartu ke Riwayat.
      // Selama memproses, label berganti OUTCOME_BUSY_LABEL.
      case "close":
        // Mulai mengembalikan tampilan (JSX).
        return (
          // Tombol (key unik untuk React; bisa diklik; kelas Tailwind).
          <button key={id} type="button" data-testid={`action-${id}`} disabled={busy !== null} onClick={() => runOutcome("close")} className={OUTLINE}>
            {icon}
            {isBusy ? OUTCOME_BUSY_LABEL : label}
          </button>
        );
      // "Coba lagi": tombol utama (PRIMARY) yang menjalankan runRerun.
      case "rerun":
        // Mulai mengembalikan tampilan (JSX).
        return (
          // Tombol (key unik untuk React; bisa diklik; kelas Tailwind).
          <button key={id} type="button" data-testid={`action-${id}`} disabled={busy !== null} onClick={runRerun} className={PRIMARY}>
            {icon}
            {label}
          </button>
        );
      // "Lanjutkan di ekstensi": menjalankan runExtension (memberi izin ekstensi melanjutkan di tab lowongan).
      case "continue_extension":
        // Mulai mengembalikan tampilan (JSX).
        return (
          // Tombol (key unik untuk React; bisa diklik; kelas Tailwind).
          <button key={id} type="button" data-testid={`action-${id}`} disabled={busy !== null} onClick={runExtension} className={OUTLINE}>
            {icon}
            {label}
          </button>
        );
      // "Muat ulang status": hanya meminta induk memuat ulang (onChanged("refresh")). Tanpa panggilan API milik komponen ini. `void` di depan
      // pemanggilan async sengaja membuang Promise-nya (tanda "tidak ditunggu"), agar linter tidak mengeluh dan klik tidak memblokir.
      case "refresh":
        // Mulai mengembalikan tampilan (JSX).
        return (
          // Tombol (key unik untuk React; bisa diklik; kelas Tailwind).
          <button key={id} type="button" data-testid={`action-${id}`} disabled={busy !== null} onClick={() => { void onChanged("refresh"); }} className={OUTLINE}>
            {icon}
            {label}
          </button>
        );
    }
  }

  // ---- Struktur JSX utama ----
  // <section> berbingkai (kuning bila `choice`, putih bila tidak; data-stage berisi tahap untuk tes) berisi, berurutan:
  //   1. Paragraf penjelasan tahap riwayat (explanation) bila ada.
  //   2. Paragraf pengantar tiga pilihan (OUTCOME_INTRO[outcomeIntroKind(stage, row)]) bila `choice`.
  //   3. Deretan tombol: `actions.map(render)` (flex-wrap = turun baris bila sempit).
  //   4. Kotak konfirmasi `confirming && (...)`: teks CONFIRM_SENT_NOTE atau RETRY_FRESH_NOTE, tombol "Ya" (runOutcome(confirming)) dan "Batal".
  //      Di dalam blok `confirming &&`, TypeScript menyempit tipe `confirming` menjadi bukan-null, sehingga aman diteruskan ke runOutcome.
  //   5. Kotak galat merah `error && (...)`, role="alert" agar pembaca layar segera membacakannya.
  // Pola `{kondisi && <X/>}` = tampilkan X hanya bila kondisi benar (seperti @if). Template literal pada className menyusun kelas dari state.
  return (
    // Bagian halaman (penanda tes status-actions; kelas Tailwind).
    <section data-testid="status-actions" data-stage={stage} aria-label="Tindakan untuk persetujuan ini" className={`${className} rounded-xl border-2 px-3 py-2.5 ${choice ? "border-amber-300/70 bg-amber-50/60" : "border-black/[8%] bg-white"}`}>
      {/* Penjelasan tahap riwayat, hanya bila ada. */}
      {explanation && <p data-testid="status-explanation" className="mb-2 text-xs leading-relaxed text-muted-foreground">{explanation}</p>}
      {/* Pengantar tiga pilihan, hanya bila kartu meminta pilihan. */}
      {choice && <p data-testid="outcome-intro" className="text-xs leading-relaxed text-amber-950">{OUTCOME_INTRO[outcomeIntroKind(stage, row)]}</p>}
      {/* Deretan tombol: actions.map(render) memanggil render untuk tiap id; flex-wrap turun baris bila sempit. */}
      <div className={`${choice ? "mt-2.5" : ""} flex flex-wrap items-center gap-2`}>{actions.map(render)}</div>
      {/* Kotak konfirmasi, tampil sesudah tombol Sudah terkirim atau Belum terkirim ditekan. */}
      {confirming && (
        // Kotak konfirmasi (role group untuk pembaca layar).
        <div role="group" aria-label="Konfirmasi" data-testid="outcome-confirm" className="mt-2.5 rounded-lg border-2 border-black/[10%] bg-white p-2.5">
          {/* Catatan konfirmasi sesuai tombol yang terbuka. */}
          <p className="text-xs leading-relaxed">{confirming === "confirm_sent" ? CONFIRM_SENT_NOTE : RETRY_FRESH_NOTE}</p>
          {/* Baris tombol Ya dan Batal. */}
          <div className="mt-2 flex flex-wrap gap-2">
            {/* Tombol Ya: memanggil runOutcome dengan tindakan yang dikonfirmasi; mati selama proses. */}
            <button type="button" data-testid="outcome-confirm-yes" disabled={busy !== null} onClick={() => runOutcome(confirming)} className={PRIMARY}>
              {/* Spinner kecil selama proses. */}
              {busy === confirming && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {/* Label: teks sibuk saat proses, selain itu teks Ya sesuai tindakan. */}
              {busy === confirming ? OUTCOME_BUSY_LABEL : CONFIRM_YES_LABEL[confirming]}
            </button>
            {/* Tombol Batal: menutup kotak konfirmasi tanpa memanggil backend. */}
            <button type="button" data-testid="outcome-confirm-cancel" disabled={busy !== null} onClick={() => setConfirming(null)} className={OUTLINE}>
              {/* Teks Batal. */}
              {CONFIRM_CANCEL_LABEL}
            </button>
          </div>
        </div>
      )}
      {/* Kotak galat merah, hanya bila error tidak kosong. */}
      {error && (
        // Paragraf galat; role alert dibacakan segera oleh pembaca layar.
        <p role="alert" data-testid="status-actions-error" className="mt-2 rounded-lg border-2 border-red-100 bg-red-50 p-2 text-xs text-red-700">
          {/* Isi pesan galat. */}
          {error}
        </p>
      )}
    </section>
  );
}

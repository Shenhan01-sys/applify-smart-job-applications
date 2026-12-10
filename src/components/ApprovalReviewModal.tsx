/**
 * ApprovalReviewModal.tsx
 * =======================
 *
 * PERAN FILE
 * Modal (kotak dialog yang muncul di atas halaman) untuk memeriksa SATU permintaan persetujuan lamaran sebelum lamaran
 * itu dikirim. Di sini pengguna melihat surat lamaran buatan AI, jawaban formulir yang disiapkan agen beserta tingkat
 * keyakinannya, lalu memilih Setujui atau Tolak. Inilah titik human-in-the-loop (manusia ikut memutuskan) di Applify:
 * tidak ada lamaran yang dikirim sebelum pengguna menekan Setujui di modal ini. Selain itu modal ini mengurus empat hal
 * pendukung: menyunting surat (drafnya disimpan di sessionStorage browser), menulis ulang surat lewat AI, menyunting
 * satu jawaban formulir, dan melengkapi isian Data Pribadi yang kosong (telepon, kota, negara, dan sejenisnya).
 *
 * POSISI DI ALUR APPLIFY
 * 1. Pengguna membuat draf lewat "Lamar dengan AI" di halaman Lowongan. Hasilnya satu baris di tabel
 *    `approval_requests` dengan status `pending` (isi kolomnya tercermin di interface ApprovalRequest di bawah).
 * 2. Halaman /approvals (src/routes/approvals.tsx, komponen ApprovalsPage) menampilkan daftar baris pending. Tombol
 *    "Periksa" menyimpan baris itu sebagai `selectedRequest`, lalu ApprovalsPage merender `<ApprovalReviewModal ... />`
 *    dengan props `request`, `jobUrl`, `open`, `onClose`, `onApproved`, `onRejected`, `onAnswersChanged`.
 * 3. Dari modal ini semua panggilan ke server lewat `automationApi` (src/services/automationApi.ts), yang memanggil
 *    backend Fastify: POST /api/approvals/:id/approve, POST /api/approvals/:id/reject, POST /api/approvals/:id/regenerate,
 *    PATCH /api/approvals/:id/answers, serta GET dan PUT /api/automation/settings (untuk Data Pribadi).
 * 4. Sesudah Setujui berhasil, modal memanggil `onApproved`; ApprovalsPage menutup modal dan memuat ulang daftar.
 *    Pengiriman sungguhan ke situs lowongan dikerjakan pihak lain (worker Playwright atau ekstensi browser), bukan oleh
 *    file ini; file ini hanya mengambil keputusan manusia dan mengirimkannya ke backend.
 * File ini memanggil: lib/approvalDraft.ts (draf di browser), lib/answerReview.ts (aturan tampilan jawaban),
 * lib/approveOutcome.ts dan lib/extensionConsent.ts (teks hasil Setujui), lib/personalData.ts dan
 * lib/personalDataFields.ts (isian Data Pribadi), lib/apiErrors.ts (pesan galat), components/HitlTrack.tsx (diagram
 * alur), serta komponen dialog shadcn/ui di components/ui/.
 *
 * ANALOGI LARAVEL
 * - Komponen React ini mirip satu Blade component (`<x-modal>`) yang digabung dengan komponen Livewire: ia punya tampilan
 *   (JSX, padanan Blade) sekaligus variabel yang kalau berubah membuat tampilan digambar ulang otomatis (state, padanan
 *   properti publik Livewire).
 * - `automationApi.approveApplication(...)` kira-kira `Http::post('/api/approvals/{id}/approve')` ke sebuah route di
 *   routes/api.php yang diarahkan ke ApprovalController@approve; yang mengerjakan route itu adalah Fastify di backend/.
 * - `toast.success(...)` mirip `session()->flash('success', ...)` yang ditampilkan sebagai notifikasi pop-up.
 * - Draf surat di sessionStorage mirip helper `old('cover_letter')` di Laravel: isian yang belum dikirim tidak hilang
 *   walau halaman ditutup, hanya saja tersimpan di browser, bukan di session server.
 *
 * DAFTAR ISI (urutan di file)
 * - interface ApprovalRequest: bentuk satu baris approval_requests yang diterima modal.
 * - interface ApprovalReviewModalProps: daftar props modal.
 * - type PersonalSettingsRow, PersonalLoad: tipe bantu untuk pemuatan pengaturan Data Pribadi.
 * - REJECT_PRESETS: empat alasan tolak cepat.
 * - ApprovalReviewModal (export default): komponen utama.
 *     state dan draf surat -> hitung mundur kedaluwarsa -> sunting jawaban formulir -> Data Pribadi ->
 *     handleApprove / handleReject / handleRegenerate -> JSX.
 * - PersonalDataInline: formulir mini Data Pribadi di dalam modal (komponen terpisah, tidak diekspor).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Apa yang menjamin lamaran tidak terkirim tanpa persetujuan?"
 *    Di sisi file ini: satu-satunya jalur menuju POST /approve adalah handleApprove, dan itu hanya dipanggil dari tombol
 *    Setujui. Tombol itu nonaktif saat sedang loading, saat persetujuan kedaluwarsa, dan saat ada suntingan jawaban yang
 *    belum disimpan. Backend memeriksa lagi (status harus pending dan belum lewat expires_at), jadi pemeriksaan tidak
 *    hanya bergantung pada tampilan.
 * 2. "Kenapa draf surat disimpan di sessionStorage dan bukan di database?"
 *    Draf cuma berlaku di tab browser ini (teks di layar menyebutnya "Draf tersimpan di sesi browser ini"). Server baru
 *    menerima surat final ketika Setujui ditekan. Alasan pastinya tidak tercatat di kode; kemungkinan supaya tidak ada
 *    tulis ke database di setiap ketikan.
 * 3. "Apa bedanya jawaban formulir dan surat lamaran?"
 *    Surat lamaran satu teks panjang yang ditulis AI. Jawaban formulir adalah daftar pasangan pertanyaan-jawaban
 *    (kolom jsonb `answers`) yang disiapkan agen dari Profil dan Pengaturan Agen, masing-masing dengan angka keyakinan
 *    0 sampai 1. Jawaban dengan keyakinan rendah ditandai "Perlu dicek".
 * 4. "Apa yang terjadi kalau useEffect untuk timer dihapus?"
 *    Hitung mundur berhenti bergerak. State `now` hanya terisi sekali saat komponen pertama dibuat, sehingga lencana
 *    waktu dan status kedaluwarsa tidak diperbarui sampai ada render ulang karena sebab lain.
 */

// React dan hook yang dipakai. Hook = fungsi khusus React yang namanya diawali "use" dan hanya boleh dipanggil di
// tingkat atas fungsi komponen (bukan di dalam if atau loop):
// - useState: menyimpan nilai yang kalau berubah membuat tampilan digambar ulang (dijelaskan di bawah).
// - useEffect: menjalankan kode sesudah tampil atau saat nilai tertentu berubah (dijelaskan di bawah).
// - useRef: kotak penyimpan nilai yang tidak memicu render ulang, dipakai untuk menunjuk elemen DOM.
// - useId: membuat id unik yang stabil untuk menghubungkan label dengan input.
// `type FormEvent` dan `type ReactNode` hanya tipe TypeScript (dihapus saat kompilasi, tidak ada di JavaScript akhir).
// FormEvent = tipe objek event saat form dikirim; ReactNode = apa saja yang bisa dirender React (teks, elemen, null).
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
// Link dari TanStack Router: pengganti tag <a> untuk pindah halaman di dalam aplikasi tanpa memuat ulang seluruh halaman
// (aplikasi satu halaman atau SPA). Padanan Laravel: helper `route('nama')` yang dibungkus menjadi tautan.
import { Link } from '@tanstack/react-router'
// automationApi = kumpulan fungsi pemanggil backend Fastify (src/services/automationApi.ts). Padanan Laravel: kelas
// Service atau API client yang membungkus `Http::withToken(...)->post(...)`. Dipakai di sini untuk approve, reject,
// regenerate, simpan sunting jawaban, serta baca dan simpan pengaturan agen.
import { automationApi } from '@/services/automationApi'
// Mengubah galat dari API (kode status dan isi JSON) menjadi kalimat Indonesia yang bisa dibaca pengguna.
import { describeApiError } from '@/lib/apiErrors'
// Membaca jawaban POST /approve: true bila lamaran belum diantre karena pengguna harus mengizinkan ekstensi browser dulu.
import { consentRequiredFrom } from '@/lib/extensionConsent'
// Diagram langkah "Draf AI > Persetujuanmu > Antrean > Agen isi form > Terkirim" dengan satu langkah disorot.
import { HitlTrack } from '@/components/HitlTrack'
// Mengubah id platform huruf kecil (misalnya "jobstreet") menjadi nama tampilan ("JobStreet").
import { platformLabel } from '@/lib/platforms'
// lib/approveOutcome.ts: teks yang bergantung pada jalur kirim lowongan.
// - afterApproveText: penjelasan "apa yang terjadi sesudah kamu menyetujui" (agen server, ekstensi, atau umum).
// - approvedToast: teks notifikasi sesudah Setujui berhasil.
// - notQueuedRouteFrom: membaca apakah lamaran sengaja tidak diantre ("manual" untuk LinkedIn, "email_direct").
// - NotQueuedRoute: tipe hasilnya (hanya tipe, tidak ada di JavaScript akhir).
import { afterApproveText, approvedToast, notQueuedRouteFrom, type NotQueuedRoute } from '@/lib/approveOutcome'
// lib/personalData.ts: PERSONAL_DATA_LINK_LABEL = teks tautan "Isi Data Pribadi"; personalDataHint = kalimat petunjuk
// yang menyebut isian kosong mana saja yang berasal dari Data Pribadi (string kosong bila tidak ada).
import { PERSONAL_DATA_LINK_LABEL, personalDataHint } from '@/lib/personalData'
// lib/personalDataFields.ts: pemetaan label isian formulir lowongan (misalnya "Phone", "Zip code") ke kolom
// `user_automation_settings` yang dipakai tab Data Pribadi, beserta validasinya.
// - PERSONAL_FORM_TEXT: kumpulan teks tampilan formulir mini (judul, tombol, pesan).
// - buildPersonalPatch: menyusun isi PUT hanya dari kolom yang diisi.
// - missingPersonalFields: kolom yang masih kosong di pengaturan dan diminta oleh label-label kosong.
// - personalFieldCovered: true bila label itu dipetakan ke kolom yang sudah terisi di pengaturan.
// - personalFieldKeys: daftar kunci kolom unik dari sekumpulan label.
// - validatePersonalValues: galat per kolom untuk nilai yang diketik.
// - PersonalFieldKey: tipe gabungan nama kolom (hanya tipe).
import {
  PERSONAL_FORM_TEXT,
  buildPersonalPatch,
  missingPersonalFields,
  personalFieldCovered,
  personalFieldKeys,
  validatePersonalValues,
  type PersonalFieldKey,
} from '@/lib/personalDataFields'
// lib/answerReview.ts: aturan murni (tanpa React) untuk jawaban formulir di layar persetujuan.
// - LEVEL_LABEL dan SOURCE_LABEL: teks tampilan tingkat keyakinan ("Tinggi") dan asal jawaban ("Dari Profil").
// - MAX_ANSWER_EDIT_LENGTH: batas 4000 karakter jawaban yang disunting (sama dengan batas di backend).
// - answerDraftChanged dan answerDraftError: apakah suntingan berbeda dari yang tersimpan, dan pesan galat bila belum
//   boleh disimpan (kosong atau terlalu panjang).
// - applyLocalAnswerEdit: menghitung daftar jawaban baru di layar bila server tidak mengirim daftar terbaru.
// - canEditAnswer dan editableQuestionSet: hanya kartu yang namanya ada di daftar dari server yang punya tombol Edit.
// - confidenceLevel: angka 0..1 menjadi "high", "medium", atau "low".
// - countNeedingAttention dan needsAttention: kartu yang perlu dicek pengguna sebelum menyetujui.
// - normalizeAnswers: merapikan kolom `answers` (jsonb) apa pun bentuknya menjadi daftar yang aman dipakai.
// - rejectReasonHint: petunjuk di dekat tombol "Konfirmasi Tolak" selama alasan masih kosong.
// - showsConfidence: angka keyakinan hanya ditampilkan untuk jawaban yang bukan tulisan pengguna.
import {
  LEVEL_LABEL,
  MAX_ANSWER_EDIT_LENGTH,
  SOURCE_LABEL,
  answerDraftChanged,
  answerDraftError,
  applyLocalAnswerEdit,
  canEditAnswer,
  confidenceLevel,
  editableQuestionSet,
  countNeedingAttention,
  needsAttention,
  normalizeAnswers,
  rejectReasonHint,
  showsConfidence,
} from '@/lib/answerReview'
// Komponen dialog dari shadcn/ui, yang membungkus pustaka Radix UI (komponen UI tanpa gaya yang sudah memegang urusan
// fokus keyboard, tombol Esc, dan atribut aksesibilitas). Dialog = kotak modal utama; DialogContent = isinya;
// DialogHeader, DialogTitle, DialogDescription = bagian judul dan keterangan. Padanan: komponen modal Bootstrap.
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
// AlertDialog = modal kecil untuk konfirmasi (di sini: "Ada editan yang belum disetujui"). Sama-sama dari shadcn/ui
// dan Radix, tetapi tidak menutup saat klik di luar kotak, sehingga pengguna dipaksa memilih.
import { AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
// lib/approvalDraft.ts: baca, simpan, dan hapus draf surat di sessionStorage browser (kunci per id persetujuan).
import { clearApprovalDraft, readApprovalDraft, saveApprovalDraft } from '@/lib/approvalDraft'
// lucide-react = pustaka ikon SVG. Setiap nama adalah komponen ikon yang dipakai seperti tag (misalnya <Clock />).
import { ShieldCheck, XCircle, Clock, AlertTriangle, Loader2, Edit3, Eye, Sparkles } from 'lucide-react'
// sonner = pustaka notifikasi pop-up kecil ("toast"). toast.success(...) dan toast.error(...) menampilkan pesan sementara.
import { toast } from 'sonner'

/**
 * Bentuk satu permintaan persetujuan seperti yang diterima modal dari halaman /approvals.
 *
 * `interface` = kontrak tipe TypeScript: hanya ada saat kompilasi (untuk menangkap salah ketik), tidak ada di JavaScript
 * yang jalan di browser. Padanan Laravel: kira-kira docblock `@property` pada model Eloquent ApprovalRequest, hanya
 * saja di sini kompilernya benar-benar memeriksa. Tanda `?` berarti properti boleh tidak ada; `string | null` berarti
 * bisa berupa teks atau null.
 *
 * Kolom-kolomnya berasal dari tabel Postgres `approval_requests` di Supabase (id, job_title, company, platform,
 * apply_channel, cover_letter, answers, resume_url, status, expires_at, created_at). `editable_questions` diisi server
 * pada persetujuan pending dan bukan kolom mentah yang diketik pengguna.
 *
 * Catatan: induk (routes/approvals.tsx) meneruskan data lewat `request={selectedRequest as any}`, jadi kecocokan bentuk
 * data dengan interface ini tidak diperiksa kompiler; kebenarannya bergantung pada apa yang dikirim backend.
 */
interface ApprovalRequest {
  id: string
  job_title: string
  company: string
  platform: string
  /** approval_requests.apply_channel: 'extension' berarti Setujui mengantre ke Ekstensi Browser (BL-018, REQ-061). */
  apply_channel?: string | null
  cover_letter?: string
  /** jsonb from approval_requests.answers; cleaned by normalizeAnswers() before use */
  answers?: unknown
  /** UAT-062: teks pertanyaan kartu yang boleh disunting (diisi server pada persetujuan pending). */
  editable_questions?: unknown
  resume_url?: string
  status: string
  expires_at: string
  created_at: string
}

/**
 * Props modal = argumen yang dilempar induk (ApprovalsPage) ke komponen ini. Padanan Blade: atribut pada
 * `<x-approval-modal :request="$r" :open="$open" />` dan closure yang dioper ke komponen. Props bersifat baca-saja bagi
 * komponen penerima: untuk "mengubah" sesuatu di induk, komponen memanggil fungsi yang dioper induk (onClose, onApproved,
 * ...), mirip event/callback.
 *
 * - request: data persetujuan yang sedang diperiksa.
 * - jobUrl: tautan lowongan; dipakai afterApproveText untuk memilih penjelasan jalur kirim (misalnya Ashby, Lever,
 *   SmartRecruiters berjalan lewat ekstensi).
 * - open: true = modal tampil. Dikendalikan induk (controlled), bukan oleh modal sendiri.
 * - onClose: dipanggil bila modal harus ditutup (tanpa menyetujui atau menolak).
 * - onApproved: dipanggil setelah POST /approve sukses; argumennya memberi tahu apakah lamaran belum diantre
 *   (consentRequired) atau sengaja tidak diantre (notQueued).
 * - onRejected: dipanggil setelah POST /reject sukses.
 * - onAnswersChanged: dipanggil setelah satu jawaban formulir berhasil disimpan, agar daftar di induk ikut diperbarui.
 */
interface ApprovalReviewModalProps {
  request: ApprovalRequest
  /** Tautan lowongan dari data halaman Persetujuan; menentukan teks jalur kirim (Ashby, Lever, SmartRecruiters lewat ekstensi). */
  jobUrl?: string | null
  open: boolean
  onClose: () => void
  /** `consentRequired`: lamaran belum diantre; pengguna harus mengizinkan Ekstensi Browser di kartu persetujuan (tab Menunggu). */
  onApproved: (result?: { consentRequired: boolean; notQueued?: NotQueuedRoute | null }) => void
  onRejected: () => void
  /** UAT-062: daftar jawaban terbaru sesudah satu jawaban disunting dan tersimpan, supaya daftar di halaman ikut diperbarui. */
  onAnswersChanged?: (approvalId: string, answers: unknown) => void
}

// Dua tipe bantu. `Record<string, unknown>` = objek dengan kunci teks apa saja dan nilai bertipe unknown (tipe "belum
// diketahui", lebih aman daripada any karena harus diperiksa dulu sebelum dipakai). Cocok untuk baris pengaturan dari
// server yang kolomnya banyak dan hanya sebagian yang dibaca di sini.
/** Pengaturan agen apa adanya dari GET /api/automation/settings (kunci dikenali lewat lib/personalDataFields). */
type PersonalSettingsRow = Record<string, unknown>
// Status pemuatan pengaturan Data Pribadi, gabungan literal (union): hanya empat nilai ini yang diizinkan kompiler.
// 'idle' = belum dimuat atau tidak perlu; 'loading' = sedang GET; 'ready' = sudah ada; 'error' = gagal dimuat.
type PersonalLoad = 'idle' | 'loading' | 'ready' | 'error'

/**
 * Alasan tolak cepat. Menekan salah satunya mengisi kolom alasan (rejectReason) dengan teks itu; pengguna masih boleh
 * mengubahnya. `as const` membuat array ini "dibekukan" menjadi tuple baca-saja berisi teks literal, sehingga kompiler
 * tahu persis isinya (bukan sekadar string[]). Alasan tolak wajib diisi (tombol Konfirmasi Tolak mati bila kosong) dan
 * dikirim ke POST /reject, lalu disimpan di riwayat persetujuan.
 *
 * Kalau diubah: menambah atau mengganti teks hanya mengubah deretan tombol; tidak ada logika lain yang bergantung pada
 * isi teksnya.
 */
const REJECT_PRESETS = [
  "Posisi kurang cocok",
  "Gaji belum sesuai",
  "Lokasi atau model kerja tidak cocok",
  "Butuh skill yang belum kupunya",
] as const;

/**
 * ApprovalReviewModal: komponen utama (export default, jadi diimpor tanpa kurung kurawal oleh routes/approvals.tsx).
 *
 * KONSEP REACT YANG DIPAKAI (dijelaskan sekali di sini, dirujuk di bawah)
 * - Komponen = fungsi biasa yang menerima props dan mengembalikan JSX (tampilan). Padanan: Blade component.
 * - JSX = sintaks mirip HTML di dalam JavaScript. `{ekspresi}` menyisipkan nilai (padanan `{{ $x }}`),
 *   `kondisi && <X />` menampilkan X hanya bila kondisi benar (padanan @if), `daftar.map(...)` mengulang (padanan
 *   @foreach), `a ? <A /> : <B />` memilih salah satu (padanan @if/@else). Atribut `className` = atribut class HTML.
 * - Render ulang: setiap kali props atau state berubah, React memanggil fungsi komponen ini LAGI dari atas, mendapat
 *   JSX baru, membandingkannya dengan yang lama, lalu hanya menyentuh bagian DOM yang berbeda. Karena itu semua variabel
 *   biasa di dalam fungsi dihitung ulang tiap render ("turunan" dari props dan state).
 * - State (useState) = nilai yang diingat React antar render dan, bila diubah lewat fungsi pengubahnya, memicu render
 *   ulang. Padanan: properti publik komponen Livewire.
 * - Efek (useEffect) = kode yang dijalankan SESUDAH tampilan digambar, dan diulang hanya bila nilai di array dependensinya
 *   berubah. Fungsi yang dikembalikan efek adalah "cleanup" (pembersihan) yang dijalankan sebelum efek berikutnya atau saat
 *   komponen dilepas.
 * - Controlled input = elemen form yang nilainya dipegang state (`value={x}` + `onChange` yang mengubah x), jadi state
 *   selalu menjadi sumber kebenaran, bukan DOM.
 *
 * PARAMETER: lihat ApprovalReviewModalProps. Fungsi menerima satu objek props yang langsung dibongkar (destructuring)
 * menjadi variabel `request`, `jobUrl`, `open`, `onClose`, `onApproved`, `onRejected`, `onAnswersChanged`.
 *
 * NILAI KEMBALI: JSX berupa dua modal bersaudara dalam satu fragment: modal pemeriksaan (Dialog) dan modal konfirmasi
 * buang draf (AlertDialog). Peta struktur JSX ada di komentar di atas `return (`.
 *
 * LANGKAH KERJA
 * 1. Deklarasi state: status loading, alasan tolak, draf surat, status sunting, peringatan hasil tulis ulang.
 * 2. Efek: pulihkan draf surat saat berganti persetujuan; jalankan timer hitung mundur selama modal terbuka.
 * 3. Hitung nilai turunan: sisa waktu, apakah kedaluwarsa, daftar jawaban bersih, jumlah yang perlu dicek, dan apakah
 *    ada suntingan jawaban yang belum disimpan.
 * 4. Efek: muat pengaturan Data Pribadi bila ada isian kosong yang dikenali; fokuskan kolom alasan saat form tolak dibuka.
 * 5. Definisikan handler (fungsi yang dipanggil tombol): approve, reject, regenerate, sunting jawaban, tutup modal.
 * 6. Kembalikan JSX.
 *
 * KASUS TEPI
 * - Persetujuan kedaluwarsa: lencana jadi "Sudah kedaluwarsa" dan tombol Setujui nonaktif.
 * - `expires_at` yang tidak valid menghasilkan NaN; isExpired tetap false (Number.isFinite), sehingga lencana akan
 *   menampilkan "NaN menit lagi". Backend tetap menjadi penjaga terakhir (410 untuk yang sudah lewat).
 * - Modal ditutup saat ada editan surat: muncul konfirmasi simpan atau buang draf (handleCloseRequest).
 *
 * EFEK SAMPING: menulis dan menghapus sessionStorage (draf), memanggil API backend (approve, reject, regenerate, simpan
 * jawaban, baca dan simpan pengaturan), menampilkan toast, memanggil callback induk, memasang timer interval.
 *
 * Kalau diubah: cabang yang paling berbahaya adalah argumen kedua approveApplication (surat yang disetujui) dan syarat
 * `disabled` tombol Setujui. Melonggarkan syarat itu berarti pengguna bisa menyetujui versi yang berbeda dari yang
 * tampil di layar, atau menyetujui persetujuan yang sudah kedaluwarsa (backend akan menolak dengan 410, tetapi
 * pengalaman pengguna menjadi buruk).
 */
export default function ApprovalReviewModal({
  request,
  jobUrl,
  open,
  onClose,
  onApproved,
  onRejected,
  onAnswersChanged,
}: ApprovalReviewModalProps) {
  // useState(nilaiAwal) mengembalikan pasangan [nilai, fungsiPengubah]. Memanggil fungsiPengubah menjadwalkan render ulang
  // dengan nilai baru; nilai yang sedang dipegang tidak berubah di tengah render yang sama. Tiap baris di bawah memakai
  // pola ini (pembongkaran array / array destructuring).
  // loading: true selama panggilan approve, reject, atau regenerate sedang jalan. Dipakai mematikan tombol agar tidak
  // terkirim dua kali (padanan "disable the button on submit" di form Blade).
  const [loading, setLoading] = useState(false)
  // rejectReason: isi kolom "Kenapa ditolak?". showRejectForm: apakah formulir alasan tolak (dan footer mode tolak) tampil.
  const [rejectReason, setRejectReason] = useState('')
  const [showRejectForm, setShowRejectForm] = useState(false)
  // useRef: kotak `{ current }` yang bertahan antar render dan TIDAK memicu render ulang bila diubah. Di sini dipasang ke
  // elemen <textarea> alasan tolak (lewat atribut ref) supaya kodenya bisa memanggil scrollIntoView dan focus pada elemen
  // DOM aslinya. `<HTMLTextAreaElement>` adalah tipe isinya; awalnya null karena elemennya belum ada.
  const rejectReasonRef = useRef<HTMLTextAreaElement>(null)
  // Surat asli dari server. `||` memakai '' bila cover_letter undefined, null, atau string kosong. Bukan state: dihitung
  // ulang tiap render dari props.
  const originalCoverLetter = request.cover_letter || ''
  // Teks surat yang sedang ditampilkan atau disunting. Nilai awalnya memakai "lazy initializer": yang dilempar ke useState
  // adalah FUNGSI `() => ...`, dan React hanya memanggilnya sekali pada render pertama. Tanpa bentuk fungsi,
  // readApprovalDraft (membaca sessionStorage) akan dijalankan di setiap render padahal hasilnya cuma dipakai di awal.
  // Hasilnya: bila ada draf tersimpan untuk persetujuan ini, dipulihkan; kalau tidak, memakai surat asli.
  const [editedCoverLetter, setEditedCoverLetter] = useState(() => readApprovalDraft(request.id, originalCoverLetter))
  // isEditing: true = tampil textarea (mode sunting), false = tampil pratinjau teks biasa.
  // draftSaved: true bila draf berhasil tersimpan di sessionStorage (atau baru dipulihkan darinya); dipakai teks status
  // di bawah surat. confirmDiscardOpen: apakah modal konfirmasi buang draf sedang tampil.
  const [isEditing, setIsEditing] = useState(false)
  const [draftSaved, setDraftSaved] = useState(false)
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false)
  // Peringatan dari penjaga mutu backend setelah "Tulis ulang": angka yang tidak ada di surat asli.
  const [regenWarnings, setRegenWarnings] = useState<string[]>([])
  // now: "waktu sekarang" (milidetik sejak 1970) yang disimpan sebagai state supaya hitung mundur bisa digambar ulang saat
  // timer memperbaruinya. Date.now() langsung di JSX tidak akan membuat tampilan bergerak karena tidak ada yang memicu render.
  const [now, setNow] = useState(() => Date.now())

  // Efek 1: pulihkan draf saat berganti persetujuan. useEffect(fungsi, [dependensi]) menjalankan `fungsi` sesudah render
  // pertama dan setiap kali salah satu nilai di array dependensi berbeda dari render sebelumnya (dibandingkan dengan
  // `Object.is`). Di sini dependensinya id persetujuan dan teks surat asli: kalau modal dipakai untuk persetujuan lain atau
  // suratnya berubah dari server, draf dibaca ulang dari sessionStorage, teks layar diganti, status draf disesuaikan,
  // dan mode sunting dimatikan. Pada render pertama efek ini ikut jalan dan hasilnya sama dengan lazy initializer di atas
  // (tidak berbahaya, hanya mengulang). Tidak ada cleanup karena tidak ada yang perlu dilepas.
  useEffect(() => {
    const restored = readApprovalDraft(request.id, originalCoverLetter)
    setEditedCoverLetter(restored)
    setDraftSaved(restored !== originalCoverLetter)
    setIsEditing(false)
  }, [request.id, originalCoverLetter])

  /**
   * Mengubah teks surat di layar sekaligus menyimpannya sebagai draf di sessionStorage.
   *
   * Parameter: value = teks surat baru (dari textarea, atau dari hasil "Tulis ulang").
   * Nilai kembali: tidak ada (void).
   * Langkah: (1) setEditedCoverLetter(value) agar layar ikut berubah; (2) saveApprovalDraft(...) menulis ke
   * sessionStorage dan mengembalikan true bila penyimpanan berhasil (juga true saat drafnya dihapus karena sama dengan surat
   * asli); hasilnya dimasukkan ke draftSaved untuk teks status.
   * Kasus tepi: storage diblokir browser (mode privat tertentu) -> saveApprovalDraft mengembalikan false -> teks status
   * memperingatkan "Draf belum bisa disimpan lokal". Teks kosong atau sama dengan asli tidak disimpan (draf lama dihapus).
   * Efek samping: menulis atau menghapus satu kunci di sessionStorage; mengubah dua state.
   *
   * Kalau diubah: bila pemanggilan saveApprovalDraft dihapus, suntingan hilang saat modal ditutup dan dibuka lagi; bila
   * setEditedCoverLetter dihapus, textarea tidak bisa diketik (controlled input yang nilainya tidak pernah berubah).
   */
  const updateCoverLetterDraft = (value: string) => {
    setEditedCoverLetter(value)
    setDraftSaved(saveApprovalDraft(request.id, value, originalCoverLetter))
  }

  /**
   * Dipanggil Dialog saat pengguna meminta menutup modal (tombol X, tombol Esc, atau klik di luar kotak).
   *
   * Langkah: bila surat berbeda dari aslinya (ada editan) -> JANGAN tutup, tampilkan konfirmasi (setConfirmDiscardOpen).
   * Bila tidak ada editan -> hapus draf yang mungkin tersisa, matikan status draf, lalu panggil onClose induk.
   * Efek samping: bisa menghapus kunci sessionStorage; memanggil onClose.
   *
   * Kalau diubah: bila cabang `if` dihapus dan modal selalu ditutup langsung, pengguna tidak lagi ditanya; editan hanya
   * selamat bila draf sempat tersimpan di sessionStorage lewat updateCoverLetterDraft.
   */
  const handleCloseRequest = () => {
    if (editedCoverLetter !== originalCoverLetter) setConfirmDiscardOpen(true)
    else {
      clearApprovalDraft(request.id)
      setDraftSaved(false)
      onClose()
    }
  }

  /**
   * Pilihan "Simpan untuk nanti" di modal konfirmasi: simpan draf, tutup konfirmasi, lalu tutup modal utama. Draf akan
   * dipulihkan saat modal persetujuan yang sama dibuka lagi di tab browser ini.
   */
  const closeAndKeepDraft = () => {
    saveApprovalDraft(request.id, editedCoverLetter, originalCoverLetter)
    setConfirmDiscardOpen(false)
    onClose()
  }

  /**
   * Pilihan "Buang editan": hapus draf dari sessionStorage, kembalikan teks ke surat asli, tutup konfirmasi dan modal.
   * Kalau diubah: tanpa clearApprovalDraft, draf yang "dibuang" dipulihkan lagi saat modal dibuka berikutnya, karena
   * efek pemulih membaca sessionStorage. setEditedCoverLetter(originalCoverLetter) menjaga tampilan konsisten bila induk
   * tidak melepas komponen setelah onClose.
   */
  const discardDraftAndClose = () => {
    clearApprovalDraft(request.id)
    setEditedCoverLetter(originalCoverLetter)
    setDraftSaved(false)
    setConfirmDiscardOpen(false)
    onClose()
  }

  // Efek 2: timer hitung mundur. Selama modal terbuka, `now` diperbarui tiap 15 detik sehingga lencana "x menit lagi" dan
  // status kedaluwarsa ikut bergerak. Langkah: (1) bila modal tertutup, tidak melakukan apa-apa; (2) segarkan `now` seketika
  // supaya tidak menunggu 15 detik pertama; (3) pasang interval; (4) cleanup menghentikan interval, dijalankan saat modal
  // ditutup, saat expires_at berganti, atau saat komponen dilepas, sehingga tidak ada timer yang bocor.
  // `window.setInterval` (bukan setInterval polos) membuat TypeScript memberi tipe number, bukan tipe Node. `15_000` =
  // 15000 (garis bawah hanya pemisah ribuan agar mudah dibaca).
  // Kalau diubah: angka 15_000 menentukan seberapa sering tampilan menyegarkan waktu; mengecilkannya membuat lebih sering
  // render ulang tanpa manfaat besar, membesarkannya membuat status "kedaluwarsa" terlambat tampil.
  useEffect(() => {
    if (!open) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(timer)
  }, [open, request.expires_at])

  // Nilai turunan waktu (dihitung ulang tiap render dari `now` dan expires_at):
  // - timeRemaining: sisa milidetik; negatif bila sudah lewat. `new Date(teksISO).getTime()` = milidetik sejak 1970.
  // - isExpired: sudah habis. Number.isFinite menjaga agar tanggal tak valid (NaN) tidak dianggap kedaluwarsa.
  // - isExpiringSoon: kurang dari 15 menit (sudah lewat juga termasuk karena angkanya negatif); hanya untuk warna merah.
  // - minutesLeft: menit dibulatkan, tidak pernah di bawah 0.
  // - timeLeft: bila 120 menit atau lebih ditampilkan dalam jam, selain itu dalam menit.
  const timeRemaining = new Date(request.expires_at).getTime() - now
  const isExpired = Number.isFinite(timeRemaining) && timeRemaining <= 0
  const isExpiringSoon = timeRemaining < 15 * 60 * 1000 // 15 minutes
  const minutesLeft = Math.max(0, Math.round(timeRemaining / 60000))
  const timeLeft = minutesLeft >= 120
    ? { value: Math.round(minutesLeft / 60), unit: 'jam' }
    : { value: minutesLeft, unit: 'menit' }
  // edited: true bila teks di layar berbeda dari surat asli. Dipakai untuk lencana "diedit", teks status draf, dan untuk
  // memutuskan apakah surat ikut dikirim saat Setujui (hanya bila diedit).
  const edited = editedCoverLetter !== (request.cover_letter || '')
  // ---- Bagian: sunting satu jawaban formulir (UAT-062) ----
  // State: answersRaw = salinan lokal kolom `answers` dari server (bentuk mentah, diganti daftar terbaru sesudah simpan);
  // editingQuestion = teks pertanyaan kartu yang sedang disunting (null = tidak ada); answerDraft = isi textarea sunting;
  // answerError = pesan galat validasi atau simpan; savingAnswer = sedang menunggu PATCH. Hanya satu kartu bisa disunting
  // pada satu waktu. `useState<unknown>` dan `useState<string | null>` memberi tahu kompiler tipe isi state (generic).
  // STATUS UAT-062: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-04 oleh Claude (kartu persetujuan Manatal Team Online IT Tester (Yogyakarta), jawaban disunting lalu terkirim, persetujuan cd5d59ff, bukti vault 51) | BEKU: jangan ubah
  // Jawaban formulir yang bisa disunting: salinan lokal dari request.answers, diganti daftar terbaru dari server sesudah simpan.
  const [answersRaw, setAnswersRaw] = useState<unknown>(request.answers)
  const [editingQuestion, setEditingQuestion] = useState<string | null>(null)
  const [answerDraft, setAnswerDraft] = useState('')
  const [answerError, setAnswerError] = useState<string | null>(null)
  const [savingAnswer, setSavingAnswer] = useState(false)
  // Efek 3: selaraskan salinan lokal dengan props. Bila induk mengirim persetujuan lain atau daftar jawaban baru (misalnya
  // setelah daftar dimuat ulang), salinan lokal ikut diganti. Tanpa ini, answersRaw tetap membawa data persetujuan lama.
  useEffect(() => {
    setAnswersRaw(request.answers)
  }, [request.id, request.answers])
  // Efek 4: pindah ke persetujuan lain membatalkan sunting yang sedang terbuka, agar editor tidak "menempel" ke kartu
  // persetujuan sebelumnya.
  useEffect(() => {
    setEditingQuestion(null)
    setAnswerError(null)
  }, [request.id])
  // Nilai turunan jawaban formulir:
  // - answers: daftar bersih. normalizeAnswers menerima kolom jsonb dalam bentuk apa pun (array, string JSON, null, baris
  //   lama tanpa angka keyakinan) dan mengembalikan array ApprovalAnswer yang aman dipakai.
  // - editableQuestions: Set (himpunan) teks pertanyaan yang boleh disunting menurut server. Kartu di luar himpunan ini
  //   (hasil Pengaturan Agen atau Profil) tidak punya tombol Edit karena dihitung ulang dari sumbernya.
  // - needAttention: jumlah kartu yang perlu dicek (keyakinan tidak tinggi, perlu tinjau, atau kosong).
  // - editedSaved: kartu tersimpan yang sedang disunting (find mengembalikan undefined bila tidak ada).
  const answers = normalizeAnswers(answersRaw)
  const editableQuestions = editableQuestionSet(request.editable_questions)
  const needAttention = countNeedingAttention(answers)
  const editedSaved = answers.find((a) => a.question === editingQuestion)
  // unsavedAnswerEdit: true bila ada kartu dalam mode sunting DAN isinya berbeda dari yang tersimpan. `editedSaved?.answer ??
  // ''` = jawaban tersimpan, atau teks kosong bila kartunya tidak ketemu (`?.` berhenti dengan undefined bila editedSaved
  // undefined; `??` memberi nilai cadangan hanya untuk null atau undefined). Nilai ini mematikan tombol Setujui supaya
  // jawaban yang dikirim sama dengan yang terlihat di layar.
  // Suntingan yang belum disimpan tidak ikut terkirim: Setujui ditahan sampai disimpan atau dibatalkan.
  const unsavedAnswerEdit = editingQuestion !== null && answerDraftChanged(editedSaved?.answer ?? '', answerDraft)

  /**
   * Membuka mode sunting untuk satu kartu jawaban.
   * Parameter: question = teks pertanyaan (dipakai sebagai "kunci" kartu); current = jawaban sekarang, jadi isi awal textarea.
   * Efek: mengubah tiga state. Tidak memanggil server.
   */
  const startAnswerEdit = (question: string, current: string) => {
    setEditingQuestion(question)
    setAnswerDraft(current)
    setAnswerError(null)
  }
  /** Membatalkan sunting: menutup editor tanpa menyimpan dan menghapus pesan galat. Isi answerDraft dibiarkan (ditimpa saat sunting berikutnya). */
  const cancelAnswerEdit = () => {
    setEditingQuestion(null)
    setAnswerError(null)
  }
  /**
   * Menyimpan hasil sunting satu jawaban formulir ke server.
   *
   * Nilai kembali: Promise<void> (fungsi async selalu mengembalikan Promise; `await` menunggu sampai selesai tanpa membekukan
   * halaman). Langkah:
   * 1. Bila tidak ada kartu yang disunting, berhenti.
   * 2. Validasi lewat answerDraftError (kosong atau lebih dari 4000 karakter ditolak); galat ditampilkan, tidak ada panggilan
   *    ke server.
   * 3. PATCH /api/approvals/:id/answers lewat automationApi.updateApprovalAnswer(id, pertanyaan, jawaban.trim()).
   * 4. Daftar baru: pakai daftar dari server bila berupa array (bentuk resmi, kartu yang disunting bersumber "user"), jika
   *    tidak, hitung lokal lewat applyLocalAnswerEdit dengan hasil yang bentuknya sama.
   * 5. Perbarui salinan lokal, beri tahu induk lewat onAnswersChanged (opsional, karena `?.()`), tutup editor, tampilkan toast.
   * Kasus galat: panggilan gagal masuk ke catch dan pesannya ditaruh di answerError (bagian bawah textarea); editor tetap
   * terbuka agar ketikan tidak hilang. `finally` selalu mematikan status menyimpan.
   * Efek samping: PATCH ke backend yang menulis ke kolom answers di approval_requests; toast; callback induk.
   *
   * Kalau diubah: mengganti `answerDraft.trim()` menjadi `answerDraft` menyimpan spasi di ujung; menghapus cabang
   * applyLocalAnswerEdit membuat layar tidak berubah bila server tidak menyertakan daftar terbaru.
   */
  const saveAnswerEdit = async () => {
    // Guard: tanpa pertanyaan yang disunting tidak ada yang perlu disimpan. Pemeriksaan ini juga mempersempit tipe
    // editingQuestion dari `string | null` menjadi `string` untuk baris-baris berikutnya (narrowing TypeScript).
    if (editingQuestion === null) return
    const problem = answerDraftError(answerDraft)
    if (problem) {
      setAnswerError(problem)
      return
    }
    setSavingAnswer(true)
    setAnswerError(null)
    try {
      // `await` menjeda fungsi ini sampai Promise dari server selesai; baris sesudahnya baru jalan. Bila Promise gagal,
      // pengecualian dilempar dan lompat ke blok catch.
      const result = await automationApi.updateApprovalAnswer(request.id, editingQuestion, answerDraft.trim())
      // `result?.approval?.answers`: rantai optional chaining; bila result atau approval null atau undefined, hasilnya
      // undefined, bukan galat. Daftar terbaru dari server berisi kartu yang baru disunting sebagai sumber "user".
      const fromServer = result?.approval?.answers
      // Array.isArray menjadi type guard: bila true, kompiler tahu fromServer adalah array. Selain itu dihitung lokal.
      const next = Array.isArray(fromServer) ? fromServer : applyLocalAnswerEdit(answersRaw, editingQuestion, answerDraft)
      setAnswersRaw(next)
      // `?.(` memanggil fungsi hanya bila ada (prop ini opsional). Induk memakainya memperbarui daftar dan persetujuan yang
      // sedang dibuka, sehingga membuka "Periksa" lagi menampilkan teks yang tersimpan, bukan salinan lama.
      onAnswersChanged?.(request.id, next)
      setEditingQuestion(null)
      toast.success('Jawaban disimpan.')
    // `error: any` = tipe sengaja dilonggarkan karena hal yang dilempar bisa berupa apa saja; describeApiError menerima
    // unknown dan menerjemahkannya menjadi kalimat Indonesia, dengan teks cadangan di argumen kedua.
    } catch (error: any) {
      setAnswerError(describeApiError(error, 'Jawaban belum tersimpan. Coba lagi.'))
    } finally {
      setSavingAnswer(false)
    }
  }
  // personalHint: kalimat petunjuk bila ada jawaban kosong yang labelnya tampak seperti isian Data Pribadi (telepon, kota,
  // negara, ...). Jawaban kosong diambil lewat filter (jawaban yang setelah trim() panjangnya nol), lalu hanya teks
  // pertanyaannya yang diteruskan lewat map. String kosong ("") berarti tidak ada petunjuk; JSX di bawah memakainya sebagai
  // kondisi (string kosong dianggap salah).
  // Jawaban kosong untuk isian Data Pribadi (telepon, negara, kota, ...): tab itu di Pengaturan Agen belum diisi.
  const personalHint = personalDataHint(answers.filter((a) => a.answer.trim() === '').map((a) => a.question))
  // ---- Bagian: lengkapi Data Pribadi dari dalam modal (REQ-051) ----
  // Tujuan: bila formulir lowongan meminta isian pribadi yang di tab Data Pribadi (Pengaturan Agen) masih kosong, pengguna
  // bisa mengisinya langsung di sini tanpa meninggalkan modal. Pengaturan dimuat dari server hanya bila memang ada isian
  // kosong yang bisa dipetakan ke satu kolom (lihat efek di bawah), supaya modal yang tidak butuh ini tidak membuat
  // panggilan tambahan.
  // STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/personalDataFields.test.ts, tests/e2e/approvals.spec.ts) | E2E BELUM
  // Formulir Data Pribadi di dalam modal: pengaturan dimuat sekali saat modal terbuka dan hanya bila ada isian kosong
  // yang dipetakan ke satu kolom (telepon, kota, negara, ...). Menyimpan tidak menyetujui apa pun.
  const emptyQuestions = answers.filter((a) => a.answer.trim() === '').map((a) => a.question)
  // personalNeedKey: kunci kolom yang dibutuhkan, digabung jadi satu teks ("phone_number,country"). Alasan memakai teks
  // dan bukan array: dependensi useEffect dibandingkan dengan Object.is, dan array baru di tiap render selalu dianggap
  // "berubah", sehingga efek akan diulang terus. Teks yang isinya sama dianggap sama.
  const personalNeedKey = personalFieldKeys(emptyQuestions).join(',')
  // personalSettings: isi baris pengaturan agen dari server (null sebelum dimuat), dan diperbarui lokal setelah menyimpan.
  // personalLoad: status pemuatan; lihat tipe PersonalLoad.
  const [personalSettings, setPersonalSettings] = useState<PersonalSettingsRow | null>(null)
  const [personalLoad, setPersonalLoad] = useState<PersonalLoad>('idle')
  // Efek 5: memuat pengaturan agen (GET /api/automation/settings) saat modal terbuka dan ada kolom Data Pribadi yang
  // dibutuhkan. Efek dijalankan ulang bila modal dibuka, persetujuan berganti, atau kumpulan kolom yang dibutuhkan berubah.
  // Hanya dimuat bila `open` dan `personalNeedKey` tidak kosong; selain itu keluar tanpa kerja.
  useEffect(() => {
    if (!open || !personalNeedKey) return
    // Penjaga "efek sudah usang" (race condition). Bila efek ini diulang atau komponen dilepas sebelum GET selesai, cleanup di
    // bawah mengubah `cancelled` menjadi true, sehingga hasil GET yang terlambat diabaikan dan tidak menimpa state milik
    // efek yang lebih baru atau memanggil setState pada komponen yang sudah tidak ada.
    let cancelled = false
    setPersonalLoad('loading')
    // Rantai Promise (cara lain menulis async/await): .then(...) jalan bila sukses, .catch(...) bila gagal.
    automationApi
      .getSettings()
      .then((row) => {
        if (cancelled) return
        // Hanya objek yang diterima sebagai baris pengaturan; selain itu dipakai objek kosong supaya semua kolom dianggap kosong.
        // `row as PersonalSettingsRow` = type assertion: memberi tahu kompiler tipenya, tanpa mengubah nilai.
        setPersonalSettings(row && typeof row === 'object' ? (row as PersonalSettingsRow) : {})
        setPersonalLoad('ready')
      })
      .catch(() => {
        if (!cancelled) setPersonalLoad('error')
      })
    return () => {
      cancelled = true
    }
  }, [open, request.id, personalNeedKey])
  // personalCovered(label): true bila pengaturan sudah dimuat dan kolom yang dipetakan dari label itu SUDAH terisi. Kartu
  // jawaban kosong lalu menampilkan "(diisi dari Data Pribadi saat agen mengisi formulir)" alih-alih "(kosong...)", karena agen
  // memang membaca kolom itu saat mengisi formulir sesudah persetujuan.
  const personalCovered = (label: string) => personalLoad === 'ready' && personalFieldCovered(label, personalSettings)
  // rejectHint: teks petunjuk bila formulir tolak terbuka tapi alasan masih kosong; null bila tidak perlu. Dipakai di footer
  // dan dihubungkan ke textarea lewat aria-describedby (agar pembaca layar ikut membacakannya).
  const rejectHint = rejectReasonHint(showRejectForm, rejectReason)

  // Efek 6: saat formulir tolak dibuka, gulir ke kolom alasan dan beri fokus. `useRef` tadi menunjuk elemen textarea; di dalam
  // efek (sesudah DOM terbentuk) `.current` sudah terisi. Bila belum (null), efek berhenti.
  // Kolom alasan ada di dasar isi yang panjang: setelah "Tolak", gulir ke sana dan beri fokus supaya terlihat dan bisa langsung diketik.
  useEffect(() => {
    if (!showRejectForm) return
    const field = rejectReasonRef.current
    if (!field) return
    // scrollIntoView menggulir area isi sampai elemen ada di tengah (`block: 'center'`). focus({ preventScroll: true }) memberi
    // fokus keyboard tanpa menggulir lagi, supaya tidak berebut dengan scrollIntoView di atasnya.
    field.scrollIntoView({ block: 'center' })
    field.focus({ preventScroll: true })
  }, [showRejectForm])

  /**
   * Handler tombol "Setujui & Masukkan Antrean". Inilah satu-satunya tempat modal ini meminta server menyetujui lamaran.
   *
   * Langkah kerja:
   * 1. setLoading(true) agar tombol dimatikan selama menunggu.
   * 2. POST /api/approvals/:id/approve lewat automationApi.approveApplication(id, suratBilaDiedit). Surat hanya dikirim bila
   *    diedit, supaya server tidak menimpa surat yang sama dengan salinannya sendiri.
   * 3. Bila sukses: hapus draf di sessionStorage (draf sudah menjadi surat yang disetujui), baca apakah ekstensi harus
   *    diizinkan dulu (consentRequiredFrom), tampilkan toast yang sesuai jalur kirim (approvedToast), lalu panggil
   *    onApproved dengan { consentRequired, notQueued } agar induk memutuskan tampilan kartu berikutnya.
   * 4. Bila gagal: toast galat dari describeApiError. Modal tetap terbuka supaya pengguna bisa mencoba lagi.
   * 5. finally: setLoading(false) selalu dijalankan, sukses maupun gagal.
   *
   * Kasus tepi: bila surat dikosongkan lalu Setujui ditekan, `edited` bernilai true tetapi string kosong dianggap tidak ada
   * oleh automationApi.approveApplication (body dikirim kosong), sehingga server memakai surat yang tersimpan.
   * Efek samping: panggilan POST ke backend (mengubah status approval_requests dan, menurut jalurnya, mengantre pekerjaan);
   * menghapus kunci sessionStorage; toast; callback induk.
   *
   * Kalau diubah: mengirim `editedCoverLetter` tanpa memeriksa `edited` tetap benar tetapi mengirim ulang surat yang sama;
   * mengirim selalu `undefined` membuat editan pengguna diam-diam tidak ikut disetujui padahal layar menunjukkannya.
   */
  const handleApprove = async () => {
    setLoading(true)
    try {
      // Argumen kedua: operator ternary `kondisi ? a : b`. Bila surat diedit kirim teks di layar; bila tidak, undefined (properti
      // cover_letter tidak dikirim sama sekali dan server memakai suratnya sendiri).
      // The version on screen (including edits) is the one being approved.
      const result = await automationApi.approveApplication(request.id, edited ? editedCoverLetter : undefined)
      // Dijalankan hanya bila await di atas sukses (kalau gagal, lompat ke catch dan draf tetap ada untuk percobaan ulang).
      clearApprovalDraft(request.id)
      setDraftSaved(false)
      // Situs yang perlu login: lamaran belum diantre sampai pengguna mengizinkan ekstensi (kartu di tab Menunggu).
      const consentRequired = consentRequiredFrom(result)
      // LinkedIn dan lowongan email langsung tidak diantre (queued false): toast dan kartu tidak boleh menjanjikan antrean agen.
      toast.success(approvedToast(result))
      // Memberi tahu induk. Induk (ApprovalsPage.handleApproved) menutup modal dan memuat ulang daftar; jadi di titik ini modal
      // akan segera dilepas.
      onApproved({ consentRequired, notQueued: notQueuedRouteFrom(result) })
    // Galat jaringan atau respons non-2xx (misalnya 410 kedaluwarsa, 404 sudah diproses, 409 konflik kanal). Pesan ramah dibuat
    // describeApiError; teks 'Gagal menyetujui' dipakai bila respons tidak dikenali.
    } catch (error: any) {
      toast.error(describeApiError(error, 'Gagal menyetujui'))
    } finally {
      setLoading(false)
    }
  }

  /**
   * Handler tombol "Konfirmasi Tolak". Mengirim penolakan beserta alasannya ke server.
   *
   * Langkah: (1) loading true; (2) POST /api/approvals/:id/reject dengan { reason: rejectReason } lewat
   * automationApi.rejectApplication; (3) sukses -> hapus draf, toast, onRejected() (induk menutup modal dan memuat ulang);
   * (4) gagal -> toast galat; (5) finally loading false.
   * Kasus tepi: tombol Konfirmasi Tolak sudah nonaktif bila alasan kosong (`!rejectReason.trim()`), jadi fungsi ini tidak
   * dipanggil dengan alasan kosong dari UI.
   * Efek samping: mengubah status baris approval_requests di server, menghapus draf sessionStorage, memanggil callback induk.
   *
   * Kalau diubah: bila rejectReason tidak dikirim, riwayat persetujuan kehilangan catatan alasan penolakan yang dijanjikan
   * di layar ("Alasanmu tersimpan di riwayat persetujuan").
   */
  const handleReject = async () => {
    setLoading(true)
    try {
      await automationApi.rejectApplication(request.id, rejectReason)
      clearApprovalDraft(request.id)
      setDraftSaved(false)
      toast.success('Ditolak. Alasanmu tersimpan di riwayat persetujuan.')
      onRejected()
    } catch (error: any) {
      toast.error(describeApiError(error, 'Gagal menolak'))
    } finally {
      setLoading(false)
    }
  }

  /**
   * Handler tombol "Tulis ulang": meminta AI menulis ulang surat lamaran.
   *
   * Langkah kerja:
   * 1. loading true.
   * 2. POST /api/approvals/:id/regenerate lewat automationApi.regenerateCoverLetter dengan instruksi tetap (hard-coded):
   *    "Make it more concise and highlight relevant experience" (lebih ringkas dan tonjolkan pengalaman yang relevan).
   *    Pengguna tidak bisa mengetik instruksinya sendiri dari modal ini. Server menyaring hasilnya dengan penjaga mutu
   *    (misalnya angka baru yang tidak ada di surat asli) dan mengembalikan `warnings`.
   * 3. Bila `result.cover_letter` ada: ganti teks di layar lewat updateCoverLetterDraft (sekaligus menyimpannya sebagai draf),
   *    tampilkan daftar peringatan, toast sukses.
   * 4. Bila server menjawab tanpa surat baru: surat lama dibiarkan, tampil toast info, dan mode sunting dibuka supaya
   *    pengguna menyunting sendiri. Aplikasi tidak pura-pura sudah menulis ulang.
   * 5. Galat: toast. finally: loading false.
   * Kasus tepi: server juga mengembalikan `answers` terbaru, tetapi modal ini tidak membacanya; hanya `cover_letter` dan
   * `warnings` yang dipakai.
   * Efek samping: panggilan AI di server (memakai kuota dan batas laju; lihat pesan galat di lib/apiErrors.ts); mengubah
   * state teks surat, draf di sessionStorage, dan regenWarnings. Tidak ada yang dikirim ke perusahaan.
   *
   * Kalau diubah: mengganti string instruksi mengubah gaya hasil tulis ulang; mengganti updateCoverLetterDraft dengan
   * setEditedCoverLetter saja membuat draf lama di sessionStorage tetap membawa teks sebelum tulis ulang.
   */
  const handleRegenerate = async () => {
    setLoading(true)
    try {
      // `result: any` = tipe dilonggarkan karena bentuk jawaban belum diketik; bagian yang dibaca diperiksa dengan `?.` di bawah.
      const result: any = await automationApi.regenerateCoverLetter(
        request.id,
        'Make it more concise and highlight relevant experience'
      )
      if (result?.cover_letter) {
        // Lewat updateCoverLetterDraft supaya draf tersimpan ikut diganti hasil tulis ulang, bukan suntingan lama.
        updateCoverLetterDraft(result.cover_letter)
        // Array.isArray(...) ? daftar : [] memastikan nilainya selalu array. Tiap peringatan {message} diubah jadi teks
        // (`w?.message ?? ''`), lalu .filter(Boolean) membuang teks kosong ('' dianggap salah).
        setRegenWarnings(
          Array.isArray(result.warnings)
            ? result.warnings.map((w: any) => String(w?.message ?? '')).filter(Boolean)
            : []
        )
        toast.success('Surat lamaran ditulis ulang.')
      } else {
        // The backend answered without a new letter: keep the current text, never pretend it was rewritten.
        toast.info('AI tidak mengembalikan surat baru. Edit langsung lalu setujui.')
        setIsEditing(true)
      }
    } catch (error: any) {
      toast.error(describeApiError(error, 'Gagal menulis ulang'))
    } finally {
      setLoading(false)
    }
  }

  // ===== TAMPILAN (JSX) =====
  // Komponen mengembalikan JSX. Satu komponen hanya boleh mengembalikan satu akar, maka dua modal dibungkus fragment `<>...</>`
  // (pembungkus tanpa elemen HTML). Komentar tidak boleh diletakkan di dalam markup JSX, jadi peta strukturnya ada di sini.
  //
  // Catatan Tailwind: className berisi kelas utilitas (satu kelas = satu deklarasi CSS, misalnya `rounded-xl`, `px-6`,
  // `gap-3`). Awalan `sm:` berlaku mulai lebar layar sedang ke atas, `hover:` saat kursor di atas elemen, `disabled:` saat
  // tombol dinonaktifkan; `[#16150F]` adalah warna bebas dan `/15` berarti opasitas 15 persen. className berupa template
  // literal (`...${kondisi ? 'a' : 'b'}...`) memilih kelas secara kondisional, padanan @class di Blade. Atribut `data-testid`
  // hanya penanda untuk tes otomatis Playwright, tidak terlihat oleh pengguna. Atribut `role`, `aria-*`, `htmlFor`
  // adalah aksesibilitas (pembaca layar). Handler seperti `onClick={handleApprove}` memberi fungsi (tanpa tanda kurung)
  // yang dipanggil React saat klik; `onClick={() => ...}` membungkus panggilan berargumen.
  //
  // PETA STRUKTUR
  // 1. <Dialog open onOpenChange>  : modal utama. onOpenChange mendapat true atau false; ekspresi `!isOpen && handleCloseRequest()`
  //    memanggil handleCloseRequest hanya saat diminta menutup (hubungan pendek `&&`).
  //    <DialogContent> kolom flex setinggi maksimal 90 persen layar:
  //    a. <DialogHeader>: judul "Persetujuan Lamaran"; lencana hitung mundur (merah bila isExpired atau isExpiringSoon;
  //       isinya "Sudah kedaluwarsa" atau jumlah dan satuan waktu); deskripsi bahwa tidak ada yang terkirim sebelum
  //       menyetujui; paragraf kuning (data-testid real-submit-warning) berisi afterApproveText: apa yang terjadi
  //       sesudah Setujui menurut platform atau jalur kirim.
  //    b. Area gulir <div> (data-testid approval-review-scroll). Bukan ScrollArea Radix; alasannya ada di komentar
  //       JSX yang sudah ada di dalam file. Isinya berurutan:
  //       - <HitlTrack stage="gate">: diagram alur, langkah "Persetujuanmu" disorot.
  //       - Kartu lowongan: judul (request.job_title), perusahaan, label platform.
  //       - Bagian Surat Lamaran: judul dengan lencana "diedit" bila edited; tombol Edit/Pratinjau (mengalihkan isEditing) dan
  //         "Tulis ulang" (handleRegenerate); tubuh = textarea terkendali bila isEditing, selain itu teks pratinjau atau
  //         "Belum ada surat lamaran."; teks status draf; daftar peringatan hasil tulis ulang (regenWarnings).
  //       - Bagian Jawaban formulir (hanya bila answers.length > 0): keterangan dan jumlah yang perlu dicek; PersonalDataInline
  //         bila personalHint tidak kosong (dengan `fallback` petunjuk lama + tautan Isi Data Pribadi); lalu satu kartu per
  //         jawaban lewat answers.map. Kartu memuat pertanyaan, lencana "Perlu dicek", tombol Edit (hanya bila canEditAnswer),
  //         lalu mode sunting (textarea, penghitung karakter, Batal, Simpan jawaban, pesan galat) atau teks jawaban (atau
  //         penanda "diisi dari Data Pribadi" atau "kosong"), catatan server (note), alasan (reason), dan keyakinan serta
  //         sumber jawaban.
  //       - Tautan "Lihat CV terlampir" bila request.resume_url ada.
  //       - Formulir alasan tolak bila showRejectForm: empat tombol preset (REJECT_PRESETS) dan textarea alasan.
  //    c. Footer: kiri = "Berlaku sampai ..." (toLocaleString('id-ID')), rejectHint, dan petunjuk "Simpan atau batalkan
  //       suntingan jawabanmu dulu" saat unsavedAnswerEdit; kanan = dua tombol. Mode biasa: Tolak (membuka formulir tolak) dan
  //       Setujui (handleApprove; nonaktif bila loading, kedaluwarsa, ada suntingan jawaban belum tersimpan, atau sedang
  //       menyimpan jawaban). Mode tolak: Batal dan Konfirmasi Tolak (handleReject; nonaktif bila alasan kosong).
  // 2. <AlertDialog open={confirmDiscardOpen}>: konfirmasi saat modal ditutup dengan editan surat yang belum disetujui;
  //    dua pilihan: "Simpan untuk nanti" (closeAndKeepDraft) dan "Buang editan" (discardDraftAndClose).
  //
  // Pola yang berulang: `kondisi && (<elemen/>)` = tampil bila benar; `kondisi ? <A/> : <B/>` = pilih salah satu; `key=...`
  // pada elemen hasil map memberi React identitas stabil tiap item agar pembaruan daftar efisien (di daftar jawaban dipakai
  // `index`, cukup karena urutan daftar tidak diacak).
  return (
    <>
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && handleCloseRequest()}>
      <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col gap-4 rounded-2xl border-2 border-[#16150F]/15 bg-white p-0">
        <DialogHeader className="px-6 pt-6">
          <div className="flex items-center justify-between gap-3">
            <DialogTitle className="font-display text-2xl text-[#16150F]">Persetujuan Lamaran</DialogTitle>
            <span
              className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border-2 px-2.5 py-1 text-xs font-semibold ${
                isExpired || isExpiringSoon
                  ? 'border-red-300 bg-red-50 text-red-700'
                  : 'border-[#16150F]/15 bg-[#F4F1E8] text-[#16150F]'
              }`}
            >
              <Clock className="h-3 w-3" />
              {isExpired ? 'Sudah kedaluwarsa' : <><span className="font-mono">{timeLeft.value}</span> {timeLeft.unit} lagi</>}
            </span>
          </div>
          <DialogDescription className="text-sm text-[#16150F]/70">
            Tidak ada yang terkirim sebelum kamu menyetujui. Edit dulu bila perlu: versi di layar inilah yang disetujui.
          </DialogDescription>
          <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="real-submit-warning">
            {afterApproveText(request.platform, { applyChannel: request.apply_channel, jobUrl })}
          </p>
        </DialogHeader>

        {/* Radix renders the viewport child as display:table, which lets content overflow sideways */}
        {/* Div biasa, bukan ScrollArea Radix: DialogContent hanya punya max-h, sehingga h-full pada viewport Radix
            tidak pernah terselesaikan dan isi di bawah surat (jawaban formulir dan keyakinannya) tidak bisa digulir.
            Ditemukan saat uji klik produksi 19 November 2026. */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6" data-testid="approval-review-scroll">
          <HitlTrack
            stage="gate"
            caption="Setujui untuk memasukkan lamaran ke antrean agen, atau tolak bila tidak sesuai."
            className="mb-4"
          />

          {/* Job */}
          <div className="mb-4 flex items-start justify-between gap-3 rounded-2xl border-2 border-[#16150F]/10 bg-[#F4F1E8] p-4">
            <div className="min-w-0">
              <h3 className="font-display text-lg font-bold text-[#16150F] truncate">{request.job_title}</h3>
              <p className="text-sm text-[#16150F]/70">{request.company}</p>
            </div>
            <span className="shrink-0 rounded-full border-2 border-[#16150F]/15 bg-white px-2.5 py-1 text-xs font-semibold text-[#16150F]">
              {platformLabel(request.platform)}
            </span>
          </div>

          {/* Cover letter */}
          <div className="mb-4">
            <div className="mb-2 flex items-center justify-between">
              <h4 className="flex items-center gap-1.5 text-sm font-semibold text-[#16150F]">
                Surat Lamaran
                {edited && (
                  <span className="rounded-full bg-[#D2F801] px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-[#16150F]">
                    diedit
                  </span>
                )}
              </h4>
              <div className="flex gap-2">
                <button
                  onClick={() => setIsEditing(!isEditing)}
                  className="flex min-h-11 items-center gap-1 rounded-lg border-2 border-[#16150F]/15 px-3 text-xs font-semibold text-[#16150F] transition hover:border-[#0A5BE0]"
                >
                  {isEditing ? <Eye className="h-3 w-3" /> : <Edit3 className="h-3 w-3" />}
                  {isEditing ? 'Pratinjau' : 'Edit'}
                </button>
                <button
                  onClick={handleRegenerate}
                  disabled={loading}
                  className="flex min-h-11 items-center gap-1 rounded-lg bg-[#0A5BE0]/10 px-3 text-xs font-semibold text-[#0A5BE0] transition hover:bg-[#0A5BE0]/20 disabled:opacity-60"
                >
                  <Sparkles className="h-3 w-3" />
                  Tulis ulang
                </button>
              </div>
            </div>
            {isEditing ? (
              <textarea
                value={editedCoverLetter}
                onChange={(e) => updateCoverLetterDraft(e.target.value)}
                rows={10}
                className="w-full resize-none rounded-xl border-2 border-[#16150F]/15 p-4 text-sm leading-relaxed focus:border-[#0A5BE0] focus:outline-none"
              />
            ) : (
              <div className="whitespace-pre-wrap rounded-xl border-2 border-[#16150F]/10 bg-white p-4 text-sm leading-relaxed">
                {editedCoverLetter || 'Belum ada surat lamaran.'}
              </div>
            )}
            {edited && (
              <p className="mt-1 text-xs text-[#16150F]/60" role="status" aria-live="polite">
                {draftSaved ? 'Draf tersimpan di sesi browser ini.' : 'Draf belum bisa disimpan lokal. Jangan tutup halaman bila ingin mempertahankan editan.'}
              </p>
            )}
            {regenWarnings.length > 0 && (
              <div role="alert" className="mt-2 rounded-xl border-2 border-[#D9741A]/40 bg-[#D9741A]/10 p-3 text-xs text-[#16150F]">
                <p className="mb-1 flex items-center gap-1 font-semibold text-[#D9741A]">
                  <AlertTriangle className="h-3 w-3" />
                  Periksa dulu sebelum menyetujui
                </p>
                <ul className="list-disc space-y-0.5 pl-4">
                  {regenWarnings.map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Form answers prepared by the agent, with how sure it is about each one */}
          {answers.length > 0 && (
            <div className="mb-4">
              <h4 className="mb-1 text-sm font-semibold text-[#16150F]">Jawaban formulir</h4>
              <p className="mb-2 text-xs text-[#16150F]/60">
                Jawaban standar yang disiapkan agen dari Profil dan Pengaturan Agen-mu.{' '}
                {needAttention > 0 ? (
                  <span className="font-semibold text-[#D9741A]">
                    {needAttention} dari {answers.length} perlu dicek sebelum kamu menyetujui.
                  </span>
                ) : (
                  <span>Semua berkeyakinan tinggi.</span>
                )}{' '}
                Isian pada formulir lowongan yang sebenarnya dibaca agen setelah persetujuan.
                {answers.some((a) => canEditAnswer(a, editableQuestions)) && ' Jawaban tulisan AI bisa kamu sunting dengan tombol Edit.'}
              </p>
              {/* STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/personalDataFields.test.ts, tests/e2e/approvals.spec.ts) | E2E BELUM */}
              {personalHint && (
                <PersonalDataInline
                  emptyLabels={emptyQuestions}
                  settings={personalSettings}
                  loadState={personalLoad}
                  onSaved={(patch) => setPersonalSettings((prev) => ({ ...(prev ?? {}), ...patch }))}
                  onClose={onClose}
                  fallback={
                    <div
                      data-testid="approval-personal-data-hint"
                      className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border-2 border-[#D9741A]/40 bg-[#D9741A]/10 p-3 text-xs text-[#16150F]"
                    >
                      <span className="min-w-0 flex-1 basis-56">{personalHint}</span>
                      <Link
                        to="/automation-settings"
                        search={{ dari: 'persetujuan' }}
                        onClick={onClose}
                        className="inline-flex min-h-11 shrink-0 items-center rounded-lg border-2 border-[#16150F]/15 bg-white px-3 font-semibold text-[#0A5BE0] hover:border-[#0A5BE0]"
                      >
                        {PERSONAL_DATA_LINK_LABEL}
                      </Link>
                    </div>
                  }
                />
              )}
              <div className="space-y-2">
                {answers.map((answer, index) => {
                  const level = confidenceLevel(answer.confidence)
                  const attention = needsAttention(answer)
                  return (
                    <div
                      key={index}
                      data-confidence={level}
                      className={`rounded-xl border-2 p-3 ${
                        attention ? 'border-[#D9741A]/50 bg-[#D9741A]/5' : 'border-[#16150F]/10'
                      }`}
                    >
                      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                        <span className="min-w-0 break-words text-sm font-medium">{answer.question}</span>
                        <span className="flex shrink-0 items-center gap-2">
                          {attention && (
                            <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#D9741A]">
                              <AlertTriangle className="h-3 w-3" />
                              Perlu dicek
                            </span>
                          )}
                          {/* STATUS UAT-062: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-04 oleh Claude (kartu persetujuan Manatal Team Online IT Tester (Yogyakarta), jawaban disunting lalu terkirim, persetujuan cd5d59ff, bukti vault 51) | BEKU: jangan ubah */}
                          {canEditAnswer(answer, editableQuestions) && editingQuestion !== answer.question && (
                            <button
                              type="button"
                              data-testid="answer-edit-button"
                              aria-label={`Edit jawaban: ${answer.question}`}
                              onClick={() => startAnswerEdit(answer.question, answer.answer)}
                              disabled={loading || savingAnswer}
                              className="flex min-h-11 items-center gap-1 rounded-lg border-2 border-[#16150F]/15 px-3 text-xs font-semibold text-[#16150F] transition hover:border-[#0A5BE0] disabled:opacity-60"
                            >
                              <Edit3 className="h-3 w-3" />
                              Edit
                            </button>
                          )}
                        </span>
                      </div>
                      {editingQuestion === answer.question ? (
                        <div className="mt-1" data-testid="answer-edit-form">
                          <textarea
                            data-testid="answer-edit-input"
                            aria-label={`Jawaban untuk: ${answer.question}`}
                            aria-invalid={answerError ? true : undefined}
                            value={answerDraft}
                            onChange={(e) => {
                              setAnswerDraft(e.target.value)
                              if (answerError) setAnswerError(null)
                            }}
                            rows={8}
                            disabled={savingAnswer}
                            className="w-full resize-y rounded-xl border-2 border-[#16150F]/15 p-3 text-sm leading-relaxed focus:border-[#0A5BE0] focus:outline-none disabled:opacity-60"
                          />
                          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-[#16150F]/60">
                            <span className={answerDraft.trim().length > MAX_ANSWER_EDIT_LENGTH ? 'font-semibold text-red-700' : ''}>
                              <span className="font-mono">{answerDraft.trim().length.toLocaleString('id-ID')}</span> / {MAX_ANSWER_EDIT_LENGTH.toLocaleString('id-ID')} karakter
                            </span>
                            <span className="flex gap-2">
                              <button
                                type="button"
                                data-testid="answer-edit-cancel"
                                onClick={cancelAnswerEdit}
                                disabled={savingAnswer}
                                className="min-h-11 rounded-lg border-2 border-[#16150F]/15 px-3 text-xs font-semibold text-[#16150F] disabled:opacity-60"
                              >
                                Batal
                              </button>
                              <button
                                type="button"
                                data-testid="answer-edit-save"
                                onClick={saveAnswerEdit}
                                disabled={savingAnswer || answerDraftError(answerDraft) !== null}
                                className="flex min-h-11 items-center gap-1 rounded-lg bg-[#16150F] px-3 text-xs font-semibold text-white disabled:opacity-60"
                              >
                                {savingAnswer && <Loader2 className="h-3 w-3 animate-spin" />}
                                Simpan jawaban
                              </button>
                            </span>
                          </div>
                          {answerError && (
                            <p role="alert" data-testid="answer-edit-error" className="mt-1 text-xs font-semibold text-red-700">
                              {answerError}
                            </p>
                          )}
                        </div>
                      ) : (
                        <p className="whitespace-pre-wrap text-sm text-[#16150F]/80">
                          {answer.answer.trim() ? (
                            answer.answer
                          ) : personalCovered(answer.question) ? (
                            <em className="text-[#16150F]/50" data-testid="approval-answer-personal-covered">{PERSONAL_FORM_TEXT.covered}</em>
                          ) : (
                            <em className="text-[#16150F]/50">(kosong: isi dulu di Profil atau Pengaturan Agen)</em>
                          )}
                        </p>
                      )}
                      {answer.note && (
                        <p data-testid="answer-note" className="mt-1 text-xs font-medium text-[#D9741A]">
                          {answer.note}
                        </p>
                      )}
                      {/* STATUS UAT-049: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/answerReason.test.ts) | E2E BELUM */}
                      {answer.reason && (
                        <p data-testid="answer-reason" className="mt-1 text-xs text-[#16150F]/70">
                          {answer.reason}
                        </p>
                      )}
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-[#16150F]/50">
                        {showsConfidence(answer) && (
                          <span>
                            Keyakinan: <span className="font-mono">{Math.round(answer.confidence * 100)}%</span> ({LEVEL_LABEL[level]})
                          </span>
                        )}
                        {answer.source && <span>{SOURCE_LABEL[answer.source]}</span>}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {request.resume_url && (
            <a
              href={request.resume_url}
              target="_blank"
              rel="noopener noreferrer"
              className="mb-4 inline-block text-sm font-semibold text-[#0A5BE0] hover:underline"
            >
              Lihat CV terlampir
            </a>
          )}

          {showRejectForm && (
            <div className="mb-4 rounded-xl border-2 border-red-200 bg-red-50 p-4">
              <h4 id="reject-reason-label" className="mb-1 text-sm font-semibold text-red-800">
                Kenapa ditolak? <span className="text-xs font-normal">(wajib diisi)</span>
              </h4>
              <p className="mb-2 text-xs text-red-700">
                Alasanmu disimpan di riwayat persetujuan sebagai catatan keputusanmu.
              </p>
              <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="Pilihan alasan cepat">
                {REJECT_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setRejectReason(preset)}
                    className={`min-h-11 rounded-full border px-3 py-2 text-xs font-medium transition ${
                      rejectReason === preset
                        ? 'border-red-600 bg-red-600 text-white'
                        : 'border-red-200 bg-white text-red-800 hover:border-red-400'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <textarea
                ref={rejectReasonRef}
                aria-labelledby="reject-reason-label"
                aria-required="true"
                aria-describedby={rejectHint ? 'reject-reason-hint' : undefined}
                placeholder="mis. tidak cocok, gaji terlalu rendah, butuh skill yang belum kupunya..."
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                rows={3}
                className="w-full resize-none rounded-lg border-2 border-red-200 bg-white p-3 text-sm focus:outline-none focus:border-red-400"
              />
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3 border-t-2 border-[#16150F]/10 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1">
            <span className="text-xs text-[#16150F]/60">
              Berlaku sampai {new Date(request.expires_at).toLocaleString('id-ID')}
            </span>
            {rejectHint && (
              <span id="reject-reason-hint" role="status" className="text-xs font-semibold text-red-700">
                {rejectHint}
              </span>
            )}
            {unsavedAnswerEdit && !showRejectForm && (
              <span role="status" data-testid="answer-edit-unsaved-hint" className="text-xs font-semibold text-[#D9741A]">
                Simpan atau batalkan suntingan jawabanmu dulu, supaya yang disetujui sama dengan yang di layar.
              </span>
            )}
          </div>
          <div className="flex gap-3 [&>button]:flex-1 sm:[&>button]:flex-none">
            {!showRejectForm ? (
              <>
                <button
                  onClick={() => setShowRejectForm(true)}
                  disabled={loading}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl border-2 border-red-200 px-4 text-sm font-semibold text-red-600 transition hover:bg-red-50 disabled:opacity-60"
                >
                  <XCircle className="h-4 w-4" />
                  Tolak
                </button>
                <button
                  onClick={handleApprove}
                  disabled={loading || isExpired || unsavedAnswerEdit || savingAnswer}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl bg-[#16150F] px-5 text-sm font-semibold text-white transition hover:-translate-y-0.5 hover:shadow-lg disabled:opacity-60 disabled:hover:translate-y-0"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4 text-[#D2F801]" />}
                  <span className="sm:hidden">{isExpired ? 'Kedaluwarsa' : 'Setujui'}</span>
                  <span className="hidden sm:inline">{isExpired ? 'Masa Berlaku Habis' : 'Setujui & Masukkan Antrean'}</span>
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => setShowRejectForm(false)}
                  disabled={loading}
                  className="h-11 rounded-xl border-2 border-[#16150F]/15 px-4 text-sm font-semibold text-[#16150F] disabled:opacity-60"
                >
                  Batal
                </button>
                <button
                  onClick={handleReject}
                  disabled={loading || !rejectReason.trim()}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
                  Konfirmasi Tolak
                </button>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
    <AlertDialog open={confirmDiscardOpen} onOpenChange={setConfirmDiscardOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Ada editan yang belum disetujui</AlertDialogTitle>
          <AlertDialogDescription>
            Draf tersimpan hanya di sesi browser ini. Simpan untuk nanti agar bisa dipulihkan saat modal dibuka lagi, atau buang editannya.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction onClick={closeAndKeepDraft} className="min-h-11">Simpan untuk nanti</AlertDialogAction>
          <AlertDialogAction onClick={discardDraftAndClose} className="min-h-11 bg-red-600 hover:bg-red-700">Buang editan</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  )
}

/**
 * PersonalDataInline: formulir mini di dalam modal untuk melengkapi isian Data Pribadi yang kosong (REQ-051).
 *
 * Konteks: bila jawaban formulir ada yang kosong dan labelnya tampak seperti isian pribadi ("Phone", "Zip code", "Country",
 * ...), komponen ini menampilkan hanya kolom yang masih kosong di pengaturan agen, supaya pengguna mengisinya sekali dan agen
 * memakainya di semua lamaran. Penyimpanan memakai PUT /api/automation/settings, tempat yang sama dengan tab Data Pribadi di
 * Pengaturan Agen. Menyimpan TIDAK menyetujui lamaran; Setujui tetap tombol terpisah di footer modal utama.
 *
 * Props (dijelaskan juga di tipe di bawah): emptyLabels, settings, loadState, onSaved, onClose, fallback.
 * Nilai kembali: salah satu dari (a) `fallback` (petunjuk lama), (b) penanda "Memuat...", (c) null, (d) <form> lengkap.
 *
 * Urutan keputusan:
 * 1. Semua hook dipanggil dulu di bagian atas. Aturan hooks: jumlah dan urutan pemanggilan hook harus sama di setiap
 *    render, jadi tidak boleh ada `return` sebelum hook.
 * 2. Tidak ada kolom yang dikenali, atau pengaturan gagal dimuat -> tampilkan `fallback`.
 * 3. Pengaturan belum siap -> tampilkan penanda memuat.
 * 4. Hitung `fields` (kolom yang masih kosong). Tidak ada dan tidak baru saja menyimpan -> null.
 * 5. Selain itu render <form>; submit memvalidasi, menyusun patch, PUT, lalu memberi tahu induk lewat onSaved.
 *
 * Kasus tepi: sesudah semua kolom tersimpan, `fields` menjadi kosong tetapi `saved` true, sehingga komponen tetap
 * menampilkan pesan "Tersimpan" dan fokus berpindah ke pesan itu; kolom dan tombol Simpan sudah hilang.
 *
 * Kalau diubah: bila `onSaved(patch)` dihapus, state personalSettings di induk tidak berubah, jadi kolom tetap dianggap kosong
 * dan kartu jawaban terus menulis "(kosong...)" sampai halaman dimuat ulang.
 */
// STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/personalDataFields.test.ts, tests/e2e/approvals.spec.ts) | E2E BELUM
/**
 * Formulir mini untuk isian Data Pribadi yang kosong di jawaban formulir. Menyimpan lewat PUT /api/automation/settings
 * (hanya kolom yang diisi; backend memperbarui kolom itu saja), tempat yang sama dengan tab Data Pribadi di Pengaturan
 * Agen. Menyimpan tidak menyetujui lamaran: tombol Setujui tetap terpisah di dasar modal.
 * `fallback` (petunjuk lama dengan tautan) dipakai bila tidak ada isian yang jelas dipetakan atau pengaturan gagal dimuat.
 */
function PersonalDataInline({
  emptyLabels,
  settings,
  loadState,
  onSaved,
  onClose,
  fallback,
}: {
  // Tipe props ditulis langsung di tempat (inline type literal). Setiap baris: nama: tipe.
  // emptyLabels: teks pertanyaan dari kartu jawaban yang kosong (hanya yang kosong).
  emptyLabels: string[]
  // settings: baris pengaturan agen dari server; null berarti belum dimuat atau tidak ada baris.
  settings: PersonalSettingsRow | null
  // loadState: status pemuatan pengaturan, dikelola induk (lihat efek 5).
  loadState: PersonalLoad
  // onSaved: callback ke induk sesudah PUT sukses, membawa patch yang baru disimpan. `Partial<Record<K, string>>` = objek
  // yang kuncinya sebagian dari K (semuanya opsional) dengan nilai teks.
  onSaved: (patch: Partial<Record<PersonalFieldKey, string>>) => void
  // onClose: menutup modal utama; dipasang pada tautan ke Pengaturan Agen supaya modal tidak tertinggal saat pindah halaman.
  onClose: () => void
  // fallback: potongan JSX yang dirender bila form tidak bisa dipakai. `ReactNode` = tipe untuk apa saja yang bisa dirender.
  fallback: ReactNode
}) {
  // useId: id unik yang stabil per instance komponen (misalnya ":r3:"). Dipakai sebagai awalan id elemen supaya label,
  // input, dan pesan galat saling terhubung (htmlFor, aria-labelledby, aria-describedby) dan tidak bentrok bila ada dua
  // komponen sejenis di halaman.
  const idBase = useId()
  // Empat state form: values = ketikan per kolom (kunci PersonalFieldKey, nilai teks; Partial berarti tidak semua kunci
  // harus ada); errors = pesan galat per kolom; saving = sedang PUT; saved = sudah tersimpan (menampilkan pesan sukses);
  // saveError = galat umum di bawah form.
  const [values, setValues] = useState<Partial<Record<PersonalFieldKey, string>>>({})
  const [errors, setErrors] = useState<Partial<Record<PersonalFieldKey, string>>>({})
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [saveError, setSaveError] = useState('')
  // Fokus pasca-simpan (REQ-053): savedRef menunjuk paragraf pesan "Tersimpan". useRef<HTMLParagraphElement>(null) =
  // kotak penyimpan elemen <p>, diisi React lewat atribut ref saat paragraf itu muncul.
  // STATUS REQ-053: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/reviewPolish.test.ts, e2e approvals.spec) | E2E BELUM
  // Sesudah tersimpan, isian dan tombol Simpan hilang (kolomnya tidak kosong lagi): fokus dipindah ke kabar tersimpan,
  // bukan jatuh ke body (review REQ-053).
  const savedRef = useRef<HTMLParagraphElement>(null)
  // Efek: tiap kali `saved` berubah menjadi true, pindahkan fokus keyboard ke pesan tersimpan. `?.` mencegah galat bila
  // paragraf belum ada. Paragraf diberi tabIndex -1 agar bisa difokuskan lewat kode (tidak lewat tombol Tab).
  useEffect(() => {
    if (saved) savedRef.current?.focus()
  }, [saved])

  // Penjaga render (early return), semuanya SESUDAH hook. Kondisi 1: tidak ada kolom yang jelas dipetakan, atau gagal memuat
  // pengaturan -> tampilkan `fallback`. `<>{fallback}</>` = fragment pembungkus nilai ReactNode.
  if (personalFieldKeys(emptyLabels).length === 0 || loadState === 'error') return <>{fallback}</>
  // Kondisi 2: pengaturan belum siap ('idle' atau 'loading') -> penanda memuat. role="status" dan aria-live="polite" membuat
  // pembaca layar membacakan perubahan teks ini tanpa menginterupsi.
  if (loadState !== 'ready') {
    return (
      <div
        data-testid="approval-personal-data-loading"
        role="status"
        aria-live="polite"
        className="mb-2 flex items-center gap-2 rounded-xl border-2 border-[#16150F]/10 bg-[#F4F1E8] p-3 text-xs text-[#16150F]/70"
      >
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
        {PERSONAL_FORM_TEXT.loading}
      </div>
    )
  }

  // fields: kolom yang diminta label-label kosong DAN masih kosong di pengaturan. Tiap elemen membawa metadata input (label,
  // tipe, autocomplete, batas panjang) plus `formLabels` (teks asli di formulir lowongan). Daftar ini dihitung tiap render.
  const fields = missingPersonalFields(emptyLabels, settings)
  // Tidak ada yang perlu diisi dan belum ada pesan sukses yang harus ditunjukkan: tidak menampilkan apa pun (null).
  if (fields.length === 0 && !saved) return null

  /**
   * Handler submit form Data Pribadi. Dipasang di <form onSubmit={submit}>.
   *
   * Parameter: event bertipe FormEvent<HTMLFormElement>. Nilai kembali: Promise<void>.
   * Langkah: (1) preventDefault mencegah browser mengirim form dan memuat ulang halaman (padanan `wire:submit.prevent`);
   * (2) abaikan bila masih menyimpan (cegah klik ganda); (3) bersihkan status lama; (4) validasi tiap kolom dan fokuskan kolom
   * pertama yang salah; (5) susun patch hanya dari kolom terisi; (6) bila patch kosong, tampilkan pesan; (7) PUT ke
   * /api/automation/settings, lalu onSaved(patch) dan setSaved(true); (8) galat -> saveError; finally saving false.
   * Efek samping: PUT ke backend yang mengubah kolom user_automation_settings; memberi tahu induk; mengubah state.
   *
   * Kalau diubah: melewatkan validatePersonalValues berarti nomor telepon atau kode pos yang salah ikut tersimpan dan dipakai agen
   * mengisi formulir lowongan; melewatkan buildPersonalPatch berarti spasi berlebih dan kolom kosong ikut terkirim.
   */
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    // Cegah perilaku bawaan form HTML (kirim dan muat ulang halaman); semua penyimpanan lewat JavaScript di bawah.
    event.preventDefault()
    if (saving) return
    setSaved(false)
    setSaveError('')
    // validatePersonalValues mengembalikan objek { kolom: pesanGalat } hanya untuk kolom yang terisi dan tidak valid (telepon: 6
    // sampai 15 angka; kode pos: huruf, angka, spasi, tanda hubung; lainnya: wajib huruf dan batas panjang). Objek kosong = valid.
    const found = validatePersonalValues(fields, values)
    setErrors(found)
    // Cari kolom pertama (urutan tampil) yang punya galat. `found[f.key]` bernilai teks bila ada galat, sehingga dianggap benar.
    const firstInvalid = fields.find((f) => found[f.key])
    if (firstInvalid) {
      // Pindahkan fokus ke input pertama yang salah. Id elemen dibentuk sama seperti di JSX: `${idBase}-${key}`. `?.` mencegah galat
      // bila elemen tidak ditemukan.
      document.getElementById(`${idBase}-${firstInvalid.key}`)?.focus()
      return
    }
    // patch: objek { kolom: nilaiBersih } hanya untuk kolom yang diisi; spasi ganda diringkas jadi satu dan ujung dipangkas.
    const patch = buildPersonalPatch(fields, values)
    // Object.keys(patch) berisi nama kolom yang ada; panjang nol artinya pengguna belum mengisi satu pun kolom.
    if (Object.keys(patch).length === 0) {
      setSaveError(PERSONAL_FORM_TEXT.nothingToSave)
      return
    }
    setSaving(true)
    // Simpan ke server. PUT /api/automation/settings hanya memperbarui kolom yang ada di patch (menurut komentar di atas fungsi).
    try {
      await automationApi.updateSettings(patch)
      onSaved(patch)
      setSaved(true)
    // Gagal simpan (jaringan atau respons error): tampilkan pesan, form tetap terbuka beserta ketikan pengguna.
    } catch (error) {
      setSaveError(describeApiError(error, PERSONAL_FORM_TEXT.saveFailed))
    } finally {
      setSaving(false)
    }
  }

  // TAMPILAN FORM (JSX). Struktur: <form> (data-testid approval-personal-data-form, noValidate agar validasi memakai logika
  // sendiri, bukan balon validasi bawaan browser; onSubmit = submit) berisi: judul <h5> (PERSONAL_FORM_TEXT.title); kalimat
  // pengantar bila ada kolom; grid dua kolom (fields.map) berisi per kolom: <label> terhubung ke <input> lewat htmlFor dan id,
  // atribut input diambil dari definisi kolom (type, inputMode, autoComplete, maxLength, placeholder), input terkendali
  // (value dari state `values`, onChange memperbarui `values` lewat setter fungsional `prev => ({...prev, [kunci]: nilai})` dan
  // menghapus galat kolom itu), keterangan "Isian formulir: ..." yang menyebut label asli di lowongan, serta pesan galat
  // role="alert" bila ada; baris tombol: Simpan (type="submit", nonaktif saat saving, ikon berputar) dan tautan <Link> ke
  // /automation-settings (search `dari=persetujuan`) yang juga memanggil onClose; pesan galat umum; dan wilayah status
  // (`role="status" aria-live="polite"`) yang menampung pesan "Tersimpan" (fokusnya diatur savedRef dan tabIndex -1).
  // `[kunci]: nilai` adalah computed property name (nama properti dari variabel); `...prev` menyalin properti lama.
  return (
    <form
      data-testid="approval-personal-data-form"
      aria-labelledby={`${idBase}-title`}
      noValidate
      onSubmit={submit}
      className="mb-2 rounded-xl border-2 border-[#D9741A]/40 bg-[#D9741A]/10 p-3 text-xs text-[#16150F]"
    >
      <h5 id={`${idBase}-title`} className="mb-1 text-sm font-semibold">
        {PERSONAL_FORM_TEXT.title}
      </h5>
      {fields.length > 0 && <p className="mb-3">{PERSONAL_FORM_TEXT.intro}</p>}
      {fields.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {fields.map((field) => {
            const id = `${idBase}-${field.key}`
            const error = errors[field.key]
            return (
              <div key={field.key} className="min-w-0">
                <label htmlFor={id} className="mb-1 block font-semibold">
                  {field.label}
                </label>
                <input
                  id={id}
                  name={field.key}
                  data-testid={`personal-field-${field.key}`}
                  type={field.type}
                  inputMode={field.inputMode}
                  autoComplete={field.autoComplete}
                  maxLength={field.maxLength}
                  placeholder={field.placeholder}
                  value={values[field.key] ?? ''}
                  onChange={(e) => {
                    const next = e.target.value
                    setValues((prev) => ({ ...prev, [field.key]: next }))
                    if (errors[field.key]) setErrors((prev) => ({ ...prev, [field.key]: undefined }))
                  }}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? `${id}-error` : `${id}-for`}
                  className={`min-h-11 w-full rounded-lg border-2 bg-white px-3 text-sm focus:border-[#0A5BE0] focus:outline-none ${
                    error ? 'border-red-400' : 'border-[#16150F]/15'
                  }`}
                />
                <p id={`${id}-for`} className="mt-1 break-words text-[#16150F]/60">
                  {PERSONAL_FORM_TEXT.formLabelsPrefix} {field.formLabels.join(', ')}
                </p>
                {error && (
                  <p id={`${id}-error`} role="alert" className="mt-1 font-semibold text-red-700">
                    {error}
                  </p>
                )}
              </div>
            )
          })}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        {fields.length > 0 && (
          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0A5BE0] px-4 text-sm font-semibold text-white transition hover:bg-[#0256d3] disabled:opacity-60 sm:w-auto"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {saving ? PERSONAL_FORM_TEXT.saving : PERSONAL_FORM_TEXT.save}
          </button>
        )}
        <Link
          to="/automation-settings"
          search={{ dari: 'persetujuan' }}
          onClick={onClose}
          className="inline-flex min-h-11 items-center font-semibold text-[#0A5BE0] underline"
        >
          {PERSONAL_FORM_TEXT.openSettings}
        </Link>
      </div>
      {saveError && (
        <p role="alert" data-testid="approval-personal-data-error" className="mt-2 font-semibold text-red-700">
          {saveError}
        </p>
      )}
      <div role="status" aria-live="polite">
        {saved && (
          <p ref={savedRef} tabIndex={-1} data-testid="approval-personal-data-saved" className="mt-2 font-semibold text-emerald-800 focus:outline-none">
            {PERSONAL_FORM_TEXT.saved}
          </p>
        )}
      </div>
    </form>
  )
}

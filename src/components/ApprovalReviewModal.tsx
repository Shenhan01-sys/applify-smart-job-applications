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
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react' // React: useState (state), useEffect (efek sesudah render), useId (id unik untuk aksesibilitas), useRef (rujukan ke elemen DOM)
// Link dari TanStack Router: pengganti tag <a> untuk pindah halaman di dalam aplikasi tanpa memuat ulang seluruh halaman
// (aplikasi satu halaman atau SPA). Padanan Laravel: helper `route('nama')` yang dibungkus menjadi tautan.
import { Link } from '@tanstack/react-router' // tautan navigasi SPA TanStack Router
// automationApi = kumpulan fungsi pemanggil backend Fastify (src/services/automationApi.ts). Padanan Laravel: kelas
// Service atau API client yang membungkus `Http::withToken(...)->post(...)`. Dipakai di sini untuk approve, reject,
// regenerate, simpan sunting jawaban, serta baca dan simpan pengaturan agen.
import { automationApi } from '@/services/automationApi' // automationApi: pemanggil backend (src/services/automationApi.ts)
// Mengubah galat dari API (kode status dan isi JSON) menjadi kalimat Indonesia yang bisa dibaca pengguna.
import { describeApiError } from '@/lib/apiErrors' // describeApiError: galat API menjadi kalimat Indonesia
// Membaca jawaban POST /approve: true bila lamaran belum diantre karena pengguna harus mengizinkan ekstensi browser dulu.
import { consentRequiredFrom } from '@/lib/extensionConsent' // consentRequiredFrom: membaca jawaban approve untuk tahu apakah perlu izin ekstensi
// Diagram langkah "Draf AI > Persetujuanmu > Antrean > Agen isi form > Terkirim" dengan satu langkah disorot.
import { HitlTrack } from '@/components/HitlTrack' // HitlTrack: penanda tahapan human-in-the-loop
// Mengubah id platform huruf kecil (misalnya "jobstreet") menjadi nama tampilan ("JobStreet").
import { platformLabel } from '@/lib/platforms' // platformLabel: nama platform yang enak dibaca
// lib/approveOutcome.ts: teks yang bergantung pada jalur kirim lowongan.
// - afterApproveText: penjelasan "apa yang terjadi sesudah kamu menyetujui" (agen server, ekstensi, atau umum).
// - approvedToast: teks notifikasi sesudah Setujui berhasil.
// - notQueuedRouteFrom: membaca apakah lamaran sengaja tidak diantre ("manual" untuk LinkedIn, "email_direct").
// - NotQueuedRoute: tipe hasilnya (hanya tipe, tidak ada di JavaScript akhir).
import { afterApproveText, approvedToast, notQueuedRouteFrom, type NotQueuedRoute } from '@/lib/approveOutcome' // teks hasil persetujuan, toast, dan rute "tidak diantre"
// lib/personalData.ts: PERSONAL_DATA_LINK_LABEL = teks tautan "Isi Data Pribadi"; personalDataHint = kalimat petunjuk
// yang menyebut isian kosong mana saja yang berasal dari Data Pribadi (string kosong bila tidak ada).
import { PERSONAL_DATA_LINK_LABEL, personalDataHint } from '@/lib/personalData' // label tautan dan petunjuk data pribadi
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
  PERSONAL_FORM_TEXT, // teks form data pribadi
  buildPersonalPatch, // menyusun patch pengaturan dari isian pengguna
  missingPersonalFields, // daftar field pribadi yang belum terisi
  personalFieldCovered, // apakah field pribadi sudah tercakup di pengaturan
  personalFieldKeys, // kunci field pribadi dari daftar pertanyaan kosong
  validatePersonalValues, // validasi isian data pribadi
  type PersonalFieldKey, // tipe nama field pribadi
// Akhir impor dari personalDataFields.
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
  LEVEL_LABEL, // label tingkat keyakinan jawaban
  MAX_ANSWER_EDIT_LENGTH, // batas panjang suntingan jawaban
  SOURCE_LABEL, // label sumber jawaban
  answerDraftChanged, // apakah draf jawaban berubah dari yang tersimpan
  answerDraftError, // pesan galat draf jawaban
  applyLocalAnswerEdit, // menerapkan suntingan jawaban ke daftar lokal
  canEditAnswer, // apakah jawaban boleh disunting
  confidenceLevel, // tingkat keyakinan satu jawaban
  editableQuestionSet, // himpunan pertanyaan yang boleh disunting
  countNeedingAttention, // jumlah jawaban yang butuh perhatian
  needsAttention, // apakah satu jawaban butuh perhatian
  normalizeAnswers, // mengubah data mentah menjadi daftar jawaban
  rejectReasonHint, // petunjuk alasan penolakan
  showsConfidence, // apakah keyakinan perlu ditampilkan
// Akhir impor dari answerReview.
} from '@/lib/answerReview'
// Komponen dialog dari shadcn/ui, yang membungkus pustaka Radix UI (komponen UI tanpa gaya yang sudah memegang urusan
// fokus keyboard, tombol Esc, dan atribut aksesibilitas). Dialog = kotak modal utama; DialogContent = isinya;
// DialogHeader, DialogTitle, DialogDescription = bagian judul dan keterangan. Padanan: komponen modal Bootstrap.
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog' // dialog dari shadcn/ui (Radix)
// AlertDialog = modal kecil untuk konfirmasi (di sini: "Ada editan yang belum disetujui"). Sama-sama dari shadcn/ui
// dan Radix, tetapi tidak menutup saat klik di luar kotak, sehingga pengguna dipaksa memilih.
import { AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog' // dialog konfirmasi dengan tombol aksi
// lib/approvalDraft.ts: baca, simpan, dan hapus draf surat di sessionStorage browser (kunci per id persetujuan).
import { clearApprovalDraft, readApprovalDraft, saveApprovalDraft } from '@/lib/approvalDraft' // menyimpan draf surat di penyimpanan sesi browser (hilang saat tab ditutup)
// lucide-react = pustaka ikon SVG. Setiap nama adalah komponen ikon yang dipakai seperti tag (misalnya <Clock />).
import { ShieldCheck, XCircle, Clock, AlertTriangle, Loader2, Edit3, Eye, Sparkles } from 'lucide-react' // ikon lucide-react
// sonner = pustaka notifikasi pop-up kecil ("toast"). toast.success(...) dan toast.error(...) menampilkan pesan sementara.
import { toast } from 'sonner' // toast sonner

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
  id: string // id persetujuan
  job_title: string // judul lowongan
  company: string // nama perusahaan
  platform: string // platform lowongan
  /** approval_requests.apply_channel: 'extension' berarti Setujui mengantre ke Ekstensi Browser (BL-018, REQ-061). */
  apply_channel?: string | null
  cover_letter?: string // surat lamaran dari draf
  /** jsonb from approval_requests.answers; cleaned by normalizeAnswers() before use */
  answers?: unknown
  /** UAT-062: teks pertanyaan kartu yang boleh disunting (diisi server pada persetujuan pending). */
  editable_questions?: unknown
  resume_url?: string // URL CV yang akan dilampirkan
  status: string // status persetujuan
  expires_at: string // batas waktu persetujuan (setelah itu kedaluwarsa)
  created_at: string // waktu persetujuan dibuat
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
  request: ApprovalRequest // data persetujuan yang ditinjau
  /** Tautan lowongan dari data halaman Persetujuan; menentukan teks jalur kirim (Ashby, Lever, SmartRecruiters lewat ekstensi). */
  jobUrl?: string | null
  open: boolean // true bila dialog terbuka
  onClose: () => void // callback menutup dialog
  /** `consentRequired`: lamaran belum diantre; pengguna harus mengizinkan Ekstensi Browser di kartu persetujuan (tab Menunggu). */
  onApproved: (result?: { consentRequired: boolean; notQueued?: NotQueuedRoute | null }) => void
  onRejected: () => void // callback bila ditolak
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
  "Posisi kurang cocok", // alasan tolak siap pakai 1
  "Gaji belum sesuai", // alasan tolak siap pakai 2
  "Lokasi atau model kerja tidak cocok", // alasan tolak siap pakai 3
  "Butuh skill yang belum kupunya", // alasan tolak siap pakai 4
// as const: daftar tetap read-only.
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
// KONSEP: ApprovalReviewModal adalah gerbang human-in-the-loop (HITL). Draf lamaran yang dibuat AI tidak pernah dikirim sebelum pengguna membuka dialog ini, membaca surat dan jawaban formulir, lalu menekan Setujui. Pilihan lain: Tolak (dengan alasan) atau Tulis ulang (minta AI menulis ulang surat).
// Contoh: pengguna menyunting satu kalimat surat, menekan Setujui. handleApprove memanggil POST /api/approvals/:id/approve dengan surat hasil sunting. Backend menjawab { success: true, apply_channel: "worker", queue_job_id } lalu toast sukses dan onApproved() dipanggil. Bila 409 (sudah dilamar) atau 410 (kedaluwarsa), toast galat tampil dan tidak ada tugas yang diantre.
// Kalau diubah: bila handleApprove dipanggil tanpa tombol (mis. otomatis), prinsip HITL hilang dan lamaran terkirim tanpa pengawasan; bila batas waktu isExpired dihapus, pengguna bisa menyetujui persetujuan lama yang ditolak server.
export default function ApprovalReviewModal({
  request, // data persetujuan yang ditinjau
  jobUrl, // alamat lowongan asli (untuk tautan)
  open, // true bila dialog terbuka
  onClose, // callback menutup dialog
  onApproved, // callback sesudah disetujui; membawa info izin ekstensi dan rute "tidak diantre"
  onRejected, // callback sesudah ditolak
  onAnswersChanged, // callback sesudah satu jawaban disimpan
// Akhir parameter komponen lalu isi fungsi.
}: ApprovalReviewModalProps) {
  // useState(nilaiAwal) mengembalikan pasangan [nilai, fungsiPengubah]. Memanggil fungsiPengubah menjadwalkan render ulang
  // dengan nilai baru; nilai yang sedang dipegang tidak berubah di tengah render yang sama. Tiap baris di bawah memakai
  // pola ini (pembongkaran array / array destructuring).
  // loading: true selama panggilan approve, reject, atau regenerate sedang jalan. Dipakai mematikan tombol agar tidak
  // terkirim dua kali (padanan "disable the button on submit" di form Blade).
  const [loading, setLoading] = useState(false)
  // rejectReason: isi kolom "Kenapa ditolak?". showRejectForm: apakah formulir alasan tolak (dan footer mode tolak) tampil.
  const [rejectReason, setRejectReason] = useState('')
  const [showRejectForm, setShowRejectForm] = useState(false) // true bila tombol Setujui, Tolak, atau Tulis ulang sedang menunggu server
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
  const [draftSaved, setDraftSaved] = useState(false) // true bila draf surat tersimpan di sessionStorage
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false) // true bila dialog konfirmasi "buang draf" terbuka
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
  // useEffect: saat id persetujuan atau surat asli berubah, pulihkan draf yang tersimpan (agar sunting tidak hilang bila dialog tertutup tidak sengaja). Cara lain yang hasilnya sama: mengisi useState dari fungsi inisialisasi (hanya jalan sekali, jadi tidak ikut berubah bila request berganti, dan itu sebabnya efek ini dipakai). Kalau diubah: dependency [] membuat surat tidak ikut berganti saat pengguna membuka persetujuan lain.
  useEffect(() => {
    const restored = readApprovalDraft(request.id, originalCoverLetter) // baca draf dari sessionStorage; bila tidak ada pakai surat asli
    setEditedCoverLetter(restored) // isi kotak surat dengan hasil pemulihan
    setDraftSaved(restored !== originalCoverLetter) // penanda draf tersimpan bila isinya berbeda dari asli
    setIsEditing(false) // keluar dari mode sunting
  }, [request.id, originalCoverLetter]) // dependency: ulangi bila id persetujuan atau surat asli berubah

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
    setEditedCoverLetter(value) // perbarui teks surat di layar
    setDraftSaved(saveApprovalDraft(request.id, value, originalCoverLetter)) // simpan ke sessionStorage; hasilnya true bila draf tersimpan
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
    if (editedCoverLetter !== originalCoverLetter) setConfirmDiscardOpen(true) // surat berubah: tanya dulu (buang atau simpan draf)
    else { // surat tidak berubah: tutup langsung
      clearApprovalDraft(request.id) // hapus sisa draf
      setDraftSaved(false) // penanda draf mati
      onClose() // tutup dialog
    }
  }

  /**
   * Pilihan "Simpan untuk nanti" di modal konfirmasi: simpan draf, tutup konfirmasi, lalu tutup modal utama. Draf akan
   * dipulihkan saat modal persetujuan yang sama dibuka lagi di tab browser ini.
   */
  const closeAndKeepDraft = () => {
    saveApprovalDraft(request.id, editedCoverLetter, originalCoverLetter) // simpan draf surat
    setConfirmDiscardOpen(false) // tutup dialog konfirmasi
    onClose() // tutup dialog utama
  }

  /**
   * Pilihan "Buang editan": hapus draf dari sessionStorage, kembalikan teks ke surat asli, tutup konfirmasi dan modal.
   * Kalau diubah: tanpa clearApprovalDraft, draf yang "dibuang" dipulihkan lagi saat modal dibuka berikutnya, karena
   * efek pemulih membaca sessionStorage. setEditedCoverLetter(originalCoverLetter) menjaga tampilan konsisten bila induk
   * tidak melepas komponen setelah onClose.
   */
  const discardDraftAndClose = () => {
    clearApprovalDraft(request.id) // hapus draf
    setEditedCoverLetter(originalCoverLetter) // kembalikan surat ke versi asli
    setDraftSaved(false) // penanda draf mati
    setConfirmDiscardOpen(false) // tutup dialog konfirmasi
    onClose() // tutup dialog utama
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
    if (!open) return // hanya jalankan timer saat dialog terbuka
    setNow(Date.now()) // segarkan jam sekarang saat dialog dibuka
    const timer = window.setInterval(() => setNow(Date.now()), 15_000) // perbarui "sekarang" tiap 15 detik agar hitung mundur kedaluwarsa tetap akurat
    return () => window.clearInterval(timer) // cleanup: hentikan timer saat dialog tertutup atau komponen dilepas (tanpa ini timer menumpuk)
  }, [open, request.expires_at]) // dependency: ulangi bila dialog dibuka atau batas waktu berubah

  // Nilai turunan waktu (dihitung ulang tiap render dari `now` dan expires_at):
  // - timeRemaining: sisa milidetik; negatif bila sudah lewat. `new Date(teksISO).getTime()` = milidetik sejak 1970.
  // - isExpired: sudah habis. Number.isFinite menjaga agar tanggal tak valid (NaN) tidak dianggap kedaluwarsa.
  // - isExpiringSoon: kurang dari 15 menit (sudah lewat juga termasuk karena angkanya negatif); hanya untuk warna merah.
  // - minutesLeft: menit dibulatkan, tidak pernah di bawah 0.
  // - timeLeft: bila 120 menit atau lebih ditampilkan dalam jam, selain itu dalam menit.
  const timeRemaining = new Date(request.expires_at).getTime() - now
  const isExpired = Number.isFinite(timeRemaining) && timeRemaining <= 0 // true bila waktu sisa sudah nol atau negatif
  const isExpiringSoon = timeRemaining < 15 * 60 * 1000 // 15 minutes
  const minutesLeft = Math.max(0, Math.round(timeRemaining / 60000)) // menit tersisa dibulatkan, tidak kurang dari 0
  const timeLeft = minutesLeft >= 120 // tampilkan jam bila lebih dari atau sama dengan 120 menit, selain itu menit
    ? { value: Math.round(minutesLeft / 60), unit: 'jam' } // jam = menit dibagi 60, dibulatkan
    : { value: minutesLeft, unit: 'menit' } // satuan menit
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
  const [editingQuestion, setEditingQuestion] = useState<string | null>(null) // jawaban yang sedang disunting (null = tidak ada)
  const [answerDraft, setAnswerDraft] = useState('') // teks draf jawaban yang sedang diketik
  const [answerError, setAnswerError] = useState<string | null>(null) // galat validasi atau server untuk jawaban
  const [savingAnswer, setSavingAnswer] = useState(false) // true saat jawaban sedang disimpan ke server
  // Efek 3: selaraskan salinan lokal dengan props. Bila induk mengirim persetujuan lain atau daftar jawaban baru (misalnya
  // setelah daftar dimuat ulang), salinan lokal ikut diganti. Tanpa ini, answersRaw tetap membawa data persetujuan lama.
  useEffect(() => {
    setAnswersRaw(request.answers) // sinkronkan state lokal bila data jawaban dari induk berubah
  }, [request.id, request.answers]) // dependency: id persetujuan atau jawaban dari induk
  // Efek 4: pindah ke persetujuan lain membatalkan sunting yang sedang terbuka, agar editor tidak "menempel" ke kartu
  // persetujuan sebelumnya.
  useEffect(() => {
    setEditingQuestion(null) // tutup mode sunting jawaban saat berpindah persetujuan
    setAnswerError(null) // hapus galat jawaban lama
  }, [request.id]) // dependency: id persetujuan
  // Nilai turunan jawaban formulir:
  // - answers: daftar bersih. normalizeAnswers menerima kolom jsonb dalam bentuk apa pun (array, string JSON, null, baris
  //   lama tanpa angka keyakinan) dan mengembalikan array ApprovalAnswer yang aman dipakai.
  // - editableQuestions: Set (himpunan) teks pertanyaan yang boleh disunting menurut server. Kartu di luar himpunan ini
  //   (hasil Pengaturan Agen atau Profil) tidak punya tombol Edit karena dihitung ulang dari sumbernya.
  // - needAttention: jumlah kartu yang perlu dicek (keyakinan tidak tinggi, perlu tinjau, atau kosong).
  // - editedSaved: kartu tersimpan yang sedang disunting (find mengembalikan undefined bila tidak ada).
  const answers = normalizeAnswers(answersRaw)
  const editableQuestions = editableQuestionSet(request.editable_questions) // himpunan pertanyaan yang boleh disunting
  const needAttention = countNeedingAttention(answers) // jumlah jawaban yang butuh perhatian
  const editedSaved = answers.find((a) => a.question === editingQuestion) // baris jawaban yang sedang disunting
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
    setEditingQuestion(question) // masuk mode sunting jawaban
    setAnswerDraft(current) // isi draf dengan jawaban sekarang
    setAnswerError(null) // hapus galat lama
  }
  /** Membatalkan sunting: menutup editor tanpa menyimpan dan menghapus pesan galat. Isi answerDraft dibiarkan (ditimpa saat sunting berikutnya). */
  const cancelAnswerEdit = () => {
    setEditingQuestion(null) // keluar dari mode sunting
    setAnswerError(null) // hapus galat lama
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
    const problem = answerDraftError(answerDraft) // validasi draf jawaban (kosong atau terlalu panjang)
    if (problem) { // ada masalah: tampilkan dan berhenti
      setAnswerError(problem) // tampilkan galat
      return // berhenti, tidak memanggil server
    }
    setSavingAnswer(true) // tandai sedang menyimpan
    setAnswerError(null) // hapus galat lama
    try { // pemanggilan server bisa gagal
      // `await` menjeda fungsi ini sampai Promise dari server selesai; baris sesudahnya baru jalan. Bila Promise gagal,
      // pengecualian dilempar dan lompat ke blok catch.
      const result = await automationApi.updateApprovalAnswer(request.id, editingQuestion, answerDraft.trim())
      // `result?.approval?.answers`: rantai optional chaining; bila result atau approval null atau undefined, hasilnya
      // undefined, bukan galat. Daftar terbaru dari server berisi kartu yang baru disunting sebagai sumber "user".
      const fromServer = result?.approval?.answers
      // Array.isArray menjadi type guard: bila true, kompiler tahu fromServer adalah array. Selain itu dihitung lokal.
      const next = Array.isArray(fromServer) ? fromServer : applyLocalAnswerEdit(answersRaw, editingQuestion, answerDraft)
      setAnswersRaw(next) // simpan jawaban baru di state lokal
      // `?.(` memanggil fungsi hanya bila ada (prop ini opsional). Induk memakainya memperbarui daftar dan persetujuan yang
      // sedang dibuka, sehingga membuka "Periksa" lagi menampilkan teks yang tersimpan, bukan salinan lama.
      onAnswersChanged?.(request.id, next)
      setEditingQuestion(null) // tutup mode sunting
      toast.success('Jawaban disimpan.') // beri tahu pengguna
    // `error: any` = tipe sengaja dilonggarkan karena hal yang dilempar bisa berupa apa saja; describeApiError menerima
    // unknown dan menerjemahkannya menjadi kalimat Indonesia, dengan teks cadangan di argumen kedua.
    } catch (error: any) {
      setAnswerError(describeApiError(error, 'Jawaban belum tersimpan. Coba lagi.')) // tampilkan galat dari server; jawaban lama tetap di layar
    // Selalu dijalankan.
    } finally {
      setSavingAnswer(false) // selalu jalan: lepas penanda menyimpan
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
  const [personalLoad, setPersonalLoad] = useState<PersonalLoad>('idle') // status pemuatan pengaturan pribadi: idle, loading, ready, atau error
  // Efek 5: memuat pengaturan agen (GET /api/automation/settings) saat modal terbuka dan ada kolom Data Pribadi yang
  // dibutuhkan. Efek dijalankan ulang bila modal dibuka, persetujuan berganti, atau kumpulan kolom yang dibutuhkan berubah.
  // Hanya dimuat bila `open` dan `personalNeedKey` tidak kosong; selain itu keluar tanpa kerja.
  useEffect(() => {
    if (!open || !personalNeedKey) return // tidak ada kebutuhan data pribadi atau dialog tertutup: tidak perlu memuat
    // Penjaga "efek sudah usang" (race condition). Bila efek ini diulang atau komponen dilepas sebelum GET selesai, cleanup di
    // bawah mengubah `cancelled` menjadi true, sehingga hasil GET yang terlambat diabaikan dan tidak menimpa state milik
    // efek yang lebih baru atau memanggil setState pada komponen yang sudah tidak ada.
    let cancelled = false
    setPersonalLoad('loading') // tandai sedang memuat pengaturan
    // Rantai Promise (cara lain menulis async/await): .then(...) jalan bila sukses, .catch(...) bila gagal.
    // Pengaturan pribadi dimuat lewat automationApi.getSettings (GET /api/automation/settings) hanya saat dialog terbuka dan ada pertanyaan pribadi kosong. Flag cancelled mencegah setState sesudah dialog ditutup atau berganti persetujuan (cara lain: AbortController). Kalau diubah: dependency [] membuat pengaturan tidak dimuat ulang saat berganti persetujuan.
    automationApi
      .getSettings() // kirim permintaan ke backend
      .then((row) => { // sukses
        if (cancelled) return // abaikan hasil bila efek sudah dibatalkan
        // Hanya objek yang diterima sebagai baris pengaturan; selain itu dipakai objek kosong supaya semua kolom dianggap kosong.
        // `row as PersonalSettingsRow` = type assertion: memberi tahu kompiler tipenya, tanpa mengubah nilai.
        setPersonalSettings(row && typeof row === 'object' ? (row as PersonalSettingsRow) : {})
        setPersonalLoad('ready') // pengaturan siap dipakai
      })
      .catch(() => { // galat jaringan atau server
        if (!cancelled) setPersonalLoad('error') // tandai galat bila belum dibatalkan
      })
    return () => { // cleanup: tandai dibatalkan
      cancelled = true // flag dibaca oleh callback async di atas
    }
  }, [open, request.id, personalNeedKey]) // dependency: dialog, persetujuan, dan daftar kebutuhan pribadi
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
    if (!showRejectForm) return // hanya saat form tolak terbuka
    const field = rejectReasonRef.current // ambil kotak teks alasan tolak dari ref
    if (!field) return // bila elemen belum ada, berhenti
    // scrollIntoView menggulir area isi sampai elemen ada di tengah (`block: 'center'`). focus({ preventScroll: true }) memberi
    // fokus keyboard tanpa menggulir lagi, supaya tidak berebut dengan scrollIntoView di atasnya.
    field.scrollIntoView({ block: 'center' })
    field.focus({ preventScroll: true }) // beri fokus ke kotak alasan tanpa menggulir ulang
  }, [showRejectForm]) // dependency: form tolak terbuka atau tertutup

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
  // KONSEP: inilah klik yang memberi izin kirim. Alur: tombol Setujui -> handleApprove -> POST /api/approvals/:id/approve (surat hasil sunting dikirim bila berubah). Backend memeriksa kedaluwarsa, penjaga lamaran ganda, memilih kanal (worker, ekstensi, manual, email), lalu mengantre tugas. Worker/ekstensi baru bekerja SESUDAH ini.
  // Bila gagal: ApiError ditangkap di catch dan tampil sebagai toast galat; loading dikembalikan false di finally, dialog tetap terbuka supaya pengguna bisa mencoba lagi. Kalau diubah: bila clearApprovalDraft dipindah sebelum await dan API gagal, sunting pengguna hilang.
  const handleApprove = async () => {
    setLoading(true) // tandai menunggu server (mematikan tombol)
    try { // galat dari server atau jaringan ditangkap di catch
      // Argumen kedua: operator ternary `kondisi ? a : b`. Bila surat diedit kirim teks di layar; bila tidak, undefined (properti
      // cover_letter tidak dikirim sama sekali dan server memakai suratnya sendiri).
      // The version on screen (including edits) is the one being approved.
      const result = await automationApi.approveApplication(request.id, edited ? editedCoverLetter : undefined)
      // Dijalankan hanya bila await di atas sukses (kalau gagal, lompat ke catch dan draf tetap ada untuk percobaan ulang).
      clearApprovalDraft(request.id)
      setDraftSaved(false) // penanda draf mati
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
      toast.error(describeApiError(error, 'Gagal menyetujui')) // tampilkan galat; persetujuan tetap pending
    // Selalu dijalankan.
    } finally {
      setLoading(false) // selalu jalan: lepas penanda menunggu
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
    setLoading(true) // tandai menunggu server
    try { // galat ditangkap di catch
      await automationApi.rejectApplication(request.id, rejectReason) // POST /api/approvals/:id/reject dengan alasan
      clearApprovalDraft(request.id) // hapus draf surat
      setDraftSaved(false) // penanda draf mati
      toast.success('Ditolak. Alasanmu tersimpan di riwayat persetujuan.') // beri tahu pengguna alasan tersimpan
      onRejected() // beri tahu induk: kartu pindah ke riwayat
    // Gagal menolak.
    } catch (error: any) {
      toast.error(describeApiError(error, 'Gagal menolak')) // tampilkan galat; persetujuan tetap pending
    // Selalu dijalankan.
    } finally {
      setLoading(false) // selalu jalan: lepas penanda menunggu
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
    setLoading(true) // tandai menunggu server
    try { // galat ditangkap di catch
      // `result: any` = tipe dilonggarkan karena bentuk jawaban belum diketik; bagian yang dibaca diperiksa dengan `?.` di bawah.
      const result: any = await automationApi.regenerateCoverLetter(
        request.id, // id persetujuan
        'Make it more concise and highlight relevant experience' // petunjuk tetap untuk AI (bahasa Inggris dalam kode): lebih ringkas dan tonjolkan pengalaman relevan
      )
      // Bila server mengembalikan surat baru:
      if (result?.cover_letter) {
        // Lewat updateCoverLetterDraft supaya draf tersimpan ikut diganti hasil tulis ulang, bukan suntingan lama.
        updateCoverLetterDraft(result.cover_letter)
        // Array.isArray(...) ? daftar : [] memastikan nilainya selalu array. Tiap peringatan {message} diubah jadi teks
        // (`w?.message ?? ''`), lalu .filter(Boolean) membuang teks kosong ('' dianggap salah).
        setRegenWarnings(
          Array.isArray(result.warnings) // bila server mengirim daftar peringatan, ubah menjadi teks
            ? result.warnings.map((w: any) => String(w?.message ?? '')).filter(Boolean) // ambil pesan tiap peringatan, buang yang kosong
            : [] // tanpa peringatan: daftar kosong
        )
        toast.success('Surat lamaran ditulis ulang.') // beri tahu pengguna
      // Kalau tidak: server tidak mengembalikan surat baru.
      } else {
        // The backend answered without a new letter: keep the current text, never pretend it was rewritten.
        toast.info('AI tidak mengembalikan surat baru. Edit langsung lalu setujui.')
        setIsEditing(true) // aktifkan mode sunting supaya pengguna menyunting sendiri
      }
    // Gagal menulis ulang.
    } catch (error: any) {
      toast.error(describeApiError(error, 'Gagal menulis ulang')) // tampilkan galat
    // Selalu dijalankan.
    } finally {
      setLoading(false) // selalu jalan: lepas penanda menunggu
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
  // Struktur tampilan: satu fragment berisi dua dialog sejajar. Dialog utama = kartu peninjauan (waktu sisa, surat, jawaban formulir, tombol Tolak dan Setujui). AlertDialog kedua = konfirmasi "simpan atau buang editan" saat dialog ditutup dengan surat yang sudah diubah.
  return (
    // Fragment: pembungkus tanpa elemen HTML.
    <>
    {/* Dialog utama: open dari induk; menutupnya (Esc, klik luar, silang) lewat handleCloseRequest agar editan yang belum disetujui tidak hilang tanpa tanya. */}
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && handleCloseRequest()}>
      {/* Isi dialog: kolom vertikal berlayar maksimum 90% tinggi; bagian tengah bisa digulir. */}
      <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col gap-4 rounded-2xl border-2 border-[#16150F]/15 bg-white p-0">
        {/* Kepala dialog: judul, lencana waktu, penjelasan, dan peringatan kirim. */}
        <DialogHeader className="px-6 pt-6">
          {/* Baris judul dan lencana waktu. */}
          <div className="flex items-center justify-between gap-3">
            {/* Judul dialog. */}
            <DialogTitle className="font-display text-2xl text-[#16150F]">Persetujuan Lamaran</DialogTitle>
            {/* Lencana waktu sisa: merah bila kedaluwarsa atau kurang dari 15 menit, selain itu krem. */}
            <span
              // Kelas tampilan (Tailwind CSS).
              className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border-2 px-2.5 py-1 text-xs font-semibold ${
                isExpired || isExpiringSoon
                  ? 'border-red-300 bg-red-50 text-red-700'
                  : 'border-[#16150F]/15 bg-[#F4F1E8] text-[#16150F]'
              }`}
            >
              {/* Ikon jam. */}
              <Clock className="h-3 w-3" />
              {/* Teks: "Sudah kedaluwarsa" atau sisa waktu (angka dan satuan jam atau menit). */}
              {isExpired ? 'Sudah kedaluwarsa' : <><span className="font-mono">{timeLeft.value}</span> {timeLeft.unit} lagi</>}
            </span>
          </div>
          {/* Penjelasan: tidak ada yang terkirim sebelum pengguna menyetujui. */}
          <DialogDescription className="text-sm text-[#16150F]/70">
            {/* Penegasan: tidak ada yang terkirim sebelum disetujui; versi di layar yang disetujui. */}
            Tidak ada yang terkirim sebelum kamu menyetujui. Edit dulu bila perlu: versi di layar inilah yang disetujui.
          </DialogDescription>
          {/* Peringatan kuning tentang apa yang terjadi sesudah Setujui; isinya teks dari afterApproveText (src/lib/approveOutcome.ts) menurut platform dan kanal; data-testid dipakai tes. */}
          {/* Teks tentang apa yang terjadi sesudah menyetujui, sesuai platform. */}
          <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="real-submit-warning">
            {afterApproveText(request.platform, { applyChannel: request.apply_channel, jobUrl })}
          </p>
        </DialogHeader>

        {/* Radix renders the viewport child as display:table, which lets content overflow sideways */}
        {/* Div biasa, bukan ScrollArea Radix: DialogContent hanya punya max-h, sehingga h-full pada viewport Radix
            tidak pernah terselesaikan dan isi di bawah surat (jawaban formulir dan keyakinannya) tidak bisa digulir.
            Ditemukan saat uji klik produksi 19 November 2026. */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6" data-testid="approval-review-scroll">
          {/* Penanda tahap alur human-in-the-loop: posisi "gerbang" persetujuan. */}
          <HitlTrack
            // Tahap gerbang persetujuan di jalur HITL.
            stage="gate"
            // Keterangan jalur persetujuan.
            caption="Setujui untuk memasukkan lamaran ke antrean agen, atau tolak bila tidak sesuai."
            // Kelas tampilan (Tailwind CSS).
            className="mb-4"
          />

          {/* Job */}
          <div className="mb-4 flex items-start justify-between gap-3 rounded-2xl border-2 border-[#16150F]/10 bg-[#F4F1E8] p-4">
            {/* Kiri: judul lowongan dan perusahaan. */}
            <div className="min-w-0">
              {/* Judul lowongan. */}
              <h3 className="font-display text-lg font-bold text-[#16150F] truncate">{request.job_title}</h3>
              {/* Nama perusahaan. */}
              <p className="text-sm text-[#16150F]/70">{request.company}</p>
            </div>
            {/* Lencana platform (kanan). */}
            <span className="shrink-0 rounded-full border-2 border-[#16150F]/15 bg-white px-2.5 py-1 text-xs font-semibold text-[#16150F]">
              {/* Nama platform yang ramah. */}
              {platformLabel(request.platform)}
            </span>
          </div>

          {/* Cover letter */}
          <div className="mb-4">
            {/* Baris judul bagian surat dan tombol Edit dan Tulis ulang. */}
            <div className="mb-2 flex items-center justify-between">
              {/* Judul "Surat Lamaran" dengan lencana "diedit". */}
              <h4 className="flex items-center gap-1.5 text-sm font-semibold text-[#16150F]">
                {/* Judul Surat Lamaran. */}
                Surat Lamaran
                {/* Lencana "diedit" tampil bila isi surat berbeda dari versi asli. */}
                {edited && (
                  // Teks sebaris (kelas Tailwind).
                  <span className="rounded-full bg-[#D2F801] px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-[#16150F]">
                    {/* Penanda surat sudah diedit. */}
                    diedit
                  </span>
                )}
              </h4>
              {/* Kelompok tombol Edit dan Tulis ulang. */}
              <div className="flex gap-2">
                {/* Tombol Edit/Pratinjau: membalik mode sunting (setIsEditing). Atribut onClick, className ada di tag. */}
                <button
                  // Saat diklik: () => setIsEditing(!isEditing).
                  onClick={() => setIsEditing(!isEditing)}
                  // Kelas tampilan (Tailwind CSS).
                  className="flex min-h-11 items-center gap-1 rounded-lg border-2 border-[#16150F]/15 px-3 text-xs font-semibold text-[#16150F] transition hover:border-[#0A5BE0]"
                >
                  {/* Ikon sesuai mode. */}
                  {isEditing ? <Eye className="h-3 w-3" /> : <Edit3 className="h-3 w-3" />}
                  {/* Teks sesuai mode. */}
                  {isEditing ? 'Pratinjau' : 'Edit'}
                </button>
                {/* Tombol Tulis ulang: handleRegenerate meminta AI menulis ulang surat; mati selama menunggu server. */}
                <button
                  // Saat diklik: handleRegenerate.
                  onClick={handleRegenerate}
                  // Mati bila: loading.
                  disabled={loading}
                  // Kelas tampilan (Tailwind CSS).
                  className="flex min-h-11 items-center gap-1 rounded-lg bg-[#0A5BE0]/10 px-3 text-xs font-semibold text-[#0A5BE0] transition hover:bg-[#0A5BE0]/20 disabled:opacity-60"
                >
                  {/* Ikon percik (AI). */}
                  <Sparkles className="h-3 w-3" />
                  {/* Teks tombol Tulis ulang. */}
                  Tulis ulang
                </button>
              </div>
            </div>
            {/* Mode sunting: kotak teks; selain itu surat tampil sebagai teks biasa. */}
            {isEditing ? (
              // Kolom teks panjang.
              <textarea
                // Nilai terkendali dari state: editedCoverLetter.
                value={editedCoverLetter}
                // Saat isian berubah: (e) => updateCoverLetterDraft(e.target.value).
                onChange={(e) => updateCoverLetterDraft(e.target.value)}
                // Batas atribut input.
                rows={10}
                // Kelas tampilan (Tailwind CSS).
                className="w-full resize-none rounded-xl border-2 border-[#16150F]/15 p-4 text-sm leading-relaxed focus:border-[#0A5BE0] focus:outline-none"
              />
            // Cabang kalau kondisi di atas salah.
            ) : (
              // Wadah (kelas Tailwind).
              <div className="whitespace-pre-wrap rounded-xl border-2 border-[#16150F]/10 bg-white p-4 text-sm leading-relaxed">
                {/* Isi surat, atau teks pengganti bila kosong. */}
                {editedCoverLetter || 'Belum ada surat lamaran.'}
              </div>
            )}
            {/* Keterangan status draf, hanya bila surat sudah diubah. */}
            {edited && (
              // Paragraf (pesan status (role status); kelas Tailwind).
              <p className="mt-1 text-xs text-[#16150F]/60" role="status" aria-live="polite">
                {/* Teks: draf tersimpan di sesi browser, atau peringatan bila tidak bisa disimpan. */}
                {draftSaved ? 'Draf tersimpan di sesi browser ini.' : 'Draf belum bisa disimpan lokal. Jangan tutup halaman bila ingin mempertahankan editan.'}
              </p>
            )}
            {/* Peringatan dari AI sesudah tulis ulang, hanya bila ada. */}
            {regenWarnings.length > 0 && (
              // Wadah (pesan galat atau peringatan (role alert); kelas Tailwind).
              <div role="alert" className="mt-2 rounded-xl border-2 border-[#D9741A]/40 bg-[#D9741A]/10 p-3 text-xs text-[#16150F]">
                {/* Judul peringatan. */}
                <p className="mb-1 flex items-center gap-1 font-semibold text-[#D9741A]">
                  {/* Ikon peringatan. */}
                  <AlertTriangle className="h-3 w-3" />
                  {/* Judul bagian periksa sebelum menyetujui. */}
                  Periksa dulu sebelum menyetujui
                </p>
                {/* Daftar peringatan. */}
                <ul className="list-disc space-y-0.5 pl-4">
                  {/* Satu butir per peringatan; key memakai teksnya. */}
                  {regenWarnings.map((message) => (
                    // Butir daftar (key unik untuk React).
                    <li key={message}>{message}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Form answers prepared by the agent, with how sure it is about each one */}
          {answers.length > 0 && (
            // Wadah (kelas Tailwind).
            <div className="mb-4">
              {/* Judul bagian jawaban formulir. */}
              <h4 className="mb-1 text-sm font-semibold text-[#16150F]">Jawaban formulir</h4>
              {/* Paragraf penjelasan: sumber jawaban, jumlah yang perlu dicek, dan catatan bahwa isian sebenarnya dibaca agen setelah persetujuan. */}
              <p className="mb-2 text-xs text-[#16150F]/60">
                {/* Penjelasan: jawaban standar dari Profil dan Pengaturan Agen. */}
                Jawaban standar yang disiapkan agen dari Profil dan Pengaturan Agen-mu.{' '}
                {/* Bila ada yang perlu dicek: */}
                {needAttention > 0 ? (
                  // Teks sebaris (kelas Tailwind).
                  <span className="font-semibold text-[#D9741A]">
                    {/* Teks jumlah jawaban yang perlu dicek. */}
                    {needAttention} dari {answers.length} perlu dicek sebelum kamu menyetujui.
                  </span>
                // Cabang kalau kondisi di atas salah.
                ) : (
                  // Teks sebaris.
                  <span>Semua berkeyakinan tinggi.</span>
                // Akhir cabang dan spasi.
                )}{' '}
                {/* Catatan: isian formulir asli dibaca agen setelah persetujuan. */}
                Isian pada formulir lowongan yang sebenarnya dibaca agen setelah persetujuan.
                {/* Catatan: jawaban tulisan AI bisa disunting lewat tombol Edit. */}
                {answers.some((a) => canEditAnswer(a, editableQuestions)) && ' Jawaban tulisan AI bisa kamu sunting dengan tombol Edit.'}
              </p>
              {/* STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/personalDataFields.test.ts, tests/e2e/approvals.spec.ts) | E2E BELUM */}
              {personalHint && (
                // Komponen PersonalDataInline.
                <PersonalDataInline
                  // Label pertanyaan yang masih kosong.
                  emptyLabels={emptyQuestions}
                  // Pengaturan data pribadi.
                  settings={personalSettings}
                  // Status pemuatan.
                  loadState={personalLoad}
                  // Saat tersimpan: gabungkan patch ke pengaturan.
                  onSaved={(patch) => setPersonalSettings((prev) => ({ ...(prev ?? {}), ...patch }))}
                  // Tutup modal.
                  onClose={onClose}
                  // Tampilan cadangan.
                  fallback={
                    // Wadah.
                    <div
                      // Penanda untuk tes otomatis.
                      data-testid="approval-personal-data-hint"
                      // Kelas tampilan (Tailwind CSS).
                      className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border-2 border-[#D9741A]/40 bg-[#D9741A]/10 p-3 text-xs text-[#16150F]"
                    >
                      {/* Teks sebaris (kelas Tailwind). */}
                      <span className="min-w-0 flex-1 basis-56">{personalHint}</span>
                      {/* Tautan router. */}
                      <Link
                        // Tujuan tautan: "/automation-settings".
                        to="/automation-settings"
                        // Parameter pencarian: asal dari halaman persetujuan.
                        search={{ dari: 'persetujuan' }}
                        // Saat diklik: onClose.
                        onClick={onClose}
                        // Kelas tampilan (Tailwind CSS).
                        className="inline-flex min-h-11 shrink-0 items-center rounded-lg border-2 border-[#16150F]/15 bg-white px-3 font-semibold text-[#0A5BE0] hover:border-[#0A5BE0]"
                      >
                        {/* Label tautan ke data pribadi. */}
                        {PERSONAL_DATA_LINK_LABEL}
                      </Link>
                    </div>
                  }
                />
              )}
              {/* Daftar kartu jawaban. */}
              <div className="space-y-2">
                {/* Satu kartu per jawaban formulir (answers.map). */}
                {answers.map((answer, index) => {
                  const level = confidenceLevel(answer.confidence) // tingkat keyakinan jawaban (rendah, sedang, tinggi)
                  const attention = needsAttention(answer) // true bila jawaban perlu dicek pengguna
                  return ( // kembalikan kartu satu jawaban
                    // Wadah.
                    <div
                      // key unik penanda elemen daftar untuk React.
                      key={index}
                      // Penanda tingkat keyakinan.
                      data-confidence={level}
                      // Kelas tampilan (Tailwind CSS).
                      className={`rounded-xl border-2 p-3 ${
                        attention ? 'border-[#D9741A]/50 bg-[#D9741A]/5' : 'border-[#16150F]/10'
                      }`}
                    >
                      {/* Baris atas kartu: pertanyaan dan tombol. */}
                      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                        {/* Teks pertanyaan. */}
                        <span className="min-w-0 break-words text-sm font-medium">{answer.question}</span>
                        {/* Kelompok penanda dan tombol Edit. */}
                        <span className="flex shrink-0 items-center gap-2">
                          {/* Penanda "Perlu dicek" bila jawaban butuh perhatian. */}
                          {attention && (
                            // Teks sebaris (kelas Tailwind).
                            <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#D9741A]">
                              {/* Ikon peringatan. */}
                              <AlertTriangle className="h-3 w-3" />
                              {/* Teks lencana Perlu dicek. */}
                              Perlu dicek
                            </span>
                          )}
                          {/* STATUS UAT-062: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-04 oleh Claude (kartu persetujuan Manatal Team Online IT Tester (Yogyakarta), jawaban disunting lalu terkirim, persetujuan cd5d59ff, bukti vault 51) | BEKU: jangan ubah */}
                          {canEditAnswer(answer, editableQuestions) && editingQuestion !== answer.question && (
                            // Tombol.
                            <button
                              // Jenis button (bukan submit form).
                              type="button"
                              // Penanda untuk tes otomatis.
                              data-testid="answer-edit-button"
                              // Label untuk pembaca layar.
                              aria-label={`Edit jawaban: ${answer.question}`}
                              // Saat diklik: () => startAnswerEdit(answer.question, answer.answer).
                              onClick={() => startAnswerEdit(answer.question, answer.answer)}
                              // Mati bila: loading || savingAnswer.
                              disabled={loading || savingAnswer}
                              // Kelas tampilan (Tailwind CSS).
                              className="flex min-h-11 items-center gap-1 rounded-lg border-2 border-[#16150F]/15 px-3 text-xs font-semibold text-[#16150F] transition hover:border-[#0A5BE0] disabled:opacity-60"
                            >
                              {/* Ikon pensil. */}
                              <Edit3 className="h-3 w-3" />
                              {/* Teks tombol Edit. */}
                              Edit
                            </button>
                          )}
                        </span>
                      </div>
                      {/* Mode sunting jawaban: form; selain itu jawaban tampil sebagai teks. */}
                      {editingQuestion === answer.question ? (
                        // Wadah (penanda tes answer-edit-form; kelas Tailwind).
                        <div className="mt-1" data-testid="answer-edit-form">
                          {/* Kotak teks sunting jawaban (state answerDraft); mati saat menyimpan. */}
                          <textarea
                            // Penanda untuk tes otomatis.
                            data-testid="answer-edit-input"
                            // Label untuk pembaca layar.
                            aria-label={`Jawaban untuk: ${answer.question}`}
                            // Atribut aksesibilitas untuk pembaca layar.
                            aria-invalid={answerError ? true : undefined}
                            // Nilai terkendali dari state: answerDraft.
                            value={answerDraft}
                            // Saat draf jawaban berubah:
                            onChange={(e) => {
                              // Simpan draf.
                              setAnswerDraft(e.target.value)
                              // Hapus galat lama.
                              if (answerError) setAnswerError(null)
                            }}
                            // Batas atribut input.
                            rows={8}
                            // Mati bila: savingAnswer.
                            disabled={savingAnswer}
                            // Kelas tampilan (Tailwind CSS).
                            className="w-full resize-y rounded-xl border-2 border-[#16150F]/15 p-3 text-sm leading-relaxed focus:border-[#0A5BE0] focus:outline-none disabled:opacity-60"
                          />
                          {/* Baris penghitung karakter dan tombol Batal dan Simpan. */}
                          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-[#16150F]/60">
                            {/* Penghitung karakter; merah bila melewati batas. */}
                            <span className={answerDraft.trim().length > MAX_ANSWER_EDIT_LENGTH ? 'font-semibold text-red-700' : ''}>
                              {/* Angka jumlah karakter dan batas. */}
                              <span className="font-mono">{answerDraft.trim().length.toLocaleString('id-ID')}</span> / {MAX_ANSWER_EDIT_LENGTH.toLocaleString('id-ID')} karakter
                            </span>
                            {/* Kelompok tombol. */}
                            <span className="flex gap-2">
                              {/* Tombol Batal: keluar mode sunting tanpa menyimpan. */}
                              <button
                                // Jenis button (bukan submit form).
                                type="button"
                                // Penanda untuk tes otomatis.
                                data-testid="answer-edit-cancel"
                                // Saat diklik: cancelAnswerEdit.
                                onClick={cancelAnswerEdit}
                                // Mati bila: savingAnswer.
                                disabled={savingAnswer}
                                // Kelas tampilan (Tailwind CSS).
                                className="min-h-11 rounded-lg border-2 border-[#16150F]/15 px-3 text-xs font-semibold text-[#16150F] disabled:opacity-60"
                              >
                                {/* Teks tombol Batal. */}
                                Batal
                              </button>
                              {/* Tombol Simpan jawaban: saveAnswerEdit memanggil backend; mati bila draf tidak valid. */}
                              <button
                                // Jenis button (bukan submit form).
                                type="button"
                                // Penanda untuk tes otomatis.
                                data-testid="answer-edit-save"
                                // Saat diklik: saveAnswerEdit.
                                onClick={saveAnswerEdit}
                                // Mati bila: savingAnswer || answerDraftError(answerDraft) !== null.
                                disabled={savingAnswer || answerDraftError(answerDraft) !== null}
                                // Kelas tampilan (Tailwind CSS).
                                className="flex min-h-11 items-center gap-1 rounded-lg bg-[#16150F] px-3 text-xs font-semibold text-white disabled:opacity-60"
                              >
                                {/* Spinner saat menyimpan. */}
                                {savingAnswer && <Loader2 className="h-3 w-3 animate-spin" />}
                                {/* Teks tombol Simpan jawaban. */}
                                Simpan jawaban
                              </button>
                            </span>
                          </div>
                          {/* Galat sunting jawaban, hanya bila ada. */}
                          {answerError && (
                            // Paragraf (pesan galat atau peringatan (role alert); penanda tes answer-edit-error; kelas Tailwind).
                            <p role="alert" data-testid="answer-edit-error" className="mt-1 text-xs font-semibold text-red-700">
                              {/* Isi pesan galat. */}
                              {answerError}
                            </p>
                          )}
                        </div>
                      // Cabang kalau kondisi di atas salah.
                      ) : (
                        // Paragraf (kelas Tailwind).
                        <p className="whitespace-pre-wrap text-sm text-[#16150F]/80">
                          {/* Jawaban tampil; bila kosong: penanda "sudah tercakup data pribadi" atau "kosong, isi dulu". */}
                          {answer.answer.trim() ? (
                            // Tampilkan jawaban agen.
                            answer.answer
                          // Bila tercakup data pribadi: tampilkan tampilan khusus.
                          ) : personalCovered(answer.question) ? (
                            // Komponen em (penanda tes approval-answer-personal-covered; kelas Tailwind).
                            <em className="text-[#16150F]/50" data-testid="approval-answer-personal-covered">{PERSONAL_FORM_TEXT.covered}</em>
                          // Cabang kalau kondisi di atas salah.
                          ) : (
                            // Komponen em (kelas Tailwind).
                            <em className="text-[#16150F]/50">(kosong: isi dulu di Profil atau Pengaturan Agen)</em>
                          )}
                        </p>
                      )}
                      {/* Catatan dari agen untuk jawaban ini, hanya bila ada. */}
                      {/* Paragraf (penanda tes answer-note; kelas Tailwind). */}
                      {answer.note && (
                        <p data-testid="answer-note" className="mt-1 text-xs font-medium text-[#D9741A]">
                          {/* Isi catatan. */}
                          {answer.note}
                        </p>
                      )}
                      {/* STATUS UAT-049: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/answerReason.test.ts) | E2E BELUM */}
                      {/* Paragraf (penanda tes answer-reason; kelas Tailwind). */}
                      {answer.reason && (
                        <p data-testid="answer-reason" className="mt-1 text-xs text-[#16150F]/70">
                          {/* Alasan agen memilih jawaban ini, hanya bila ada. */}
                          {answer.reason}
                        </p>
                      )}
                      {/* Baris keterangan: keyakinan dan sumber. */}
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-[#16150F]/50">
                        {/* Persentase keyakinan, hanya bila perlu ditampilkan. */}
                        {showsConfidence(answer) && (
                          // Teks sebaris.
                          <span>
                            {/* Keyakinan AI dalam persen beserta tingkat. */}
                            Keyakinan: <span className="font-mono">{Math.round(answer.confidence * 100)}%</span> ({LEVEL_LABEL[level]})
                          </span>
                        )}
                        {/* Sumber jawaban (profil, pengaturan, atau AI), hanya bila ada. */}
                        {answer.source && <span>{SOURCE_LABEL[answer.source]}</span>}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Tautan CV yang akan dilampirkan, hanya bila ada. */}
          {request.resume_url && (
            // Tautan.
            <a
              // Tujuan tautan: request.resume_url.
              href={request.resume_url}
              // Buka di tab baru.
              // Keamanan tautan keluar (tanpa akses ke jendela asal).
              target="_blank"
              rel="noopener noreferrer"
              // Kelas tampilan (Tailwind CSS).
              className="mb-4 inline-block text-sm font-semibold text-[#0A5BE0] hover:underline"
            >
              {/* Teks tautan Lihat CV terlampir. */}
              Lihat CV terlampir
            </a>
          )}

          {/* Form alasan tolak, hanya setelah pengguna menekan Tolak. */}
          {showRejectForm && (
            // Wadah (kelas Tailwind).
            <div className="mb-4 rounded-xl border-2 border-red-200 bg-red-50 p-4">
              {/* Judul form (diacu aria-labelledby). */}
              <h4 id="reject-reason-label" className="mb-1 text-sm font-semibold text-red-800">
                {/* Judul alasan penolakan (wajib diisi). */}
                Kenapa ditolak? <span className="text-xs font-normal">(wajib diisi)</span>
              </h4>
              {/* Keterangan bahwa alasan disimpan di riwayat. */}
              <p className="mb-2 text-xs text-red-700">
                {/* Catatan: alasan tersimpan di riwayat. */}
                Alasanmu disimpan di riwayat persetujuan sebagai catatan keputusanmu.
              </p>
              {/* Tombol alasan cepat (REJECT_PRESETS). */}
              <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="Pilihan alasan cepat">
                {/* Satu tombol per alasan siap pakai; klik mengisi kotak alasan. */}
                {REJECT_PRESETS.map((preset) => (
                  // Tombol.
                  <button
                    // key unik penanda elemen daftar untuk React.
                    key={preset}
                    // Jenis button (bukan submit form).
                    type="button"
                    // Saat diklik: () => setRejectReason(preset).
                    onClick={() => setRejectReason(preset)}
                    // Kelas tampilan (Tailwind CSS).
                    className={`min-h-11 rounded-full border px-3 py-2 text-xs font-medium transition ${
                      rejectReason === preset
                        ? 'border-red-600 bg-red-600 text-white'
                        : 'border-red-200 bg-white text-red-800 hover:border-red-400'
                    }`}
                  >
                    {/* Teks alasan pada tombol. */}
                    {preset}
                  </button>
                ))}
              </div>
              {/* Kotak alasan tolak: wajib diisi; ref dipakai untuk fokus otomatis. */}
              {/* Referensi ke kolom alasan penolakan. */}
              <textarea
                ref={rejectReasonRef}
                // Atribut aksesibilitas untuk pembaca layar.
                aria-labelledby="reject-reason-label"
                // Atribut aksesibilitas untuk pembaca layar.
                aria-required="true"
                // Atribut aksesibilitas untuk pembaca layar.
                aria-describedby={rejectHint ? 'reject-reason-hint' : undefined}
                // Teks petunjuk saat kosong.
                placeholder="mis. tidak cocok, gaji terlalu rendah, butuh skill yang belum kupunya..."
                // Nilai terkendali dari state: rejectReason.
                value={rejectReason}
                // Saat isian berubah: (e) => setRejectReason(e.target.value).
                onChange={(e) => setRejectReason(e.target.value)}
                // Batas atribut input.
                rows={3}
                // Kelas tampilan (Tailwind CSS).
                className="w-full resize-none rounded-lg border-2 border-red-200 bg-white p-3 text-sm focus:outline-none focus:border-red-400"
              />
            </div>
          )}
        </div>

        {/* Kaki dialog: waktu berlaku, petunjuk, dan tombol aksi. */}
        <div className="flex flex-col gap-3 border-t-2 border-[#16150F]/10 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          {/* Kolom keterangan. */}
          <div className="flex flex-col gap-1">
            {/* Batas waktu persetujuan dalam format Indonesia. */}
            <span className="text-xs text-[#16150F]/60">
              {/* Teks batas berlaku dalam format tanggal Indonesia. */}
              Berlaku sampai {new Date(request.expires_at).toLocaleString('id-ID')}
            </span>
            {/* Petunjuk bila alasan tolak belum layak (role status). */}
            {rejectHint && (
              // Teks sebaris (pesan status (role status); kelas Tailwind).
              <span id="reject-reason-hint" role="status" className="text-xs font-semibold text-red-700">
                {/* Isi petunjuk. */}
                {rejectHint}
              </span>
            )}
            {/* Petunjuk: simpan atau batalkan suntingan jawaban dulu agar yang disetujui sama dengan yang tampil. */}
            {unsavedAnswerEdit && !showRejectForm && (
              // Teks sebaris (pesan status (role status); penanda tes answer-edit-unsaved-hint; kelas Tailwind).
              <span role="status" data-testid="answer-edit-unsaved-hint" className="text-xs font-semibold text-[#D9741A]">
                {/* Pesan: simpan atau batalkan suntingan dahulu. */}
                Simpan atau batalkan suntingan jawabanmu dulu, supaya yang disetujui sama dengan yang di layar.
              </span>
            )}
          </div>
          {/* Kelompok tombol aksi utama (tombol melebar penuh di layar kecil). */}
          <div className="flex gap-3 [&>button]:flex-1 sm:[&>button]:flex-none">
            {/* Keadaan biasa: tombol Tolak dan Setujui; setelah Tolak ditekan: tombol Batal dan Konfirmasi Tolak. */}
            {!showRejectForm ? (
              // Fragment: pembungkus tanpa elemen HTML.
              <>
                {/* Tombol Tolak: membuka form alasan (belum menolak sungguhan). */}
                <button
                  // Saat diklik: () => setShowRejectForm(true).
                  onClick={() => setShowRejectForm(true)}
                  // Mati bila: loading.
                  disabled={loading}
                  // Kelas tampilan (Tailwind CSS).
                  className="flex h-11 items-center justify-center gap-2 rounded-xl border-2 border-red-200 px-4 text-sm font-semibold text-red-600 transition hover:bg-red-50 disabled:opacity-60"
                >
                  {/* Ikon silang. */}
                  <XCircle className="h-4 w-4" />
                  {/* Teks tombol Tolak. */}
                  Tolak
                </button>
                {/* Tombol Setujui: handleApprove memanggil backend; mati bila menunggu, kedaluwarsa, ada suntingan jawaban yang belum disimpan, atau sedang menyimpan jawaban. */}
                <button
                  // Saat diklik: handleApprove.
                  onClick={handleApprove}
                  // Mati bila: loading || isExpired || unsavedAnswerEdit || savingAnsw....
                  disabled={loading || isExpired || unsavedAnswerEdit || savingAnswer}
                  // Kelas tampilan (Tailwind CSS).
                  className="flex h-11 items-center justify-center gap-2 rounded-xl bg-[#16150F] px-5 text-sm font-semibold text-white transition hover:-translate-y-0.5 hover:shadow-lg disabled:opacity-60 disabled:hover:translate-y-0"
                >
                  {/* Ikon: spinner saat menunggu, selain itu perisai. */}
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4 text-[#D2F801]" />}
                  {/* Teks singkat untuk layar kecil. */}
                  <span className="sm:hidden">{isExpired ? 'Kedaluwarsa' : 'Setujui'}</span>
                  {/* Teks panjang untuk layar lebar. */}
                  <span className="hidden sm:inline">{isExpired ? 'Masa Berlaku Habis' : 'Setujui & Masukkan Antrean'}</span>
                </button>
              </>
            // Cabang kalau kondisi di atas salah.
            ) : (
              // Fragment: pembungkus tanpa elemen HTML.
              <>
                {/* Tombol Batal: menutup form alasan. */}
                <button
                  // Saat diklik: () => setShowRejectForm(false).
                  onClick={() => setShowRejectForm(false)}
                  // Mati bila: loading.
                  disabled={loading}
                  // Kelas tampilan (Tailwind CSS).
                  className="h-11 rounded-xl border-2 border-[#16150F]/15 px-4 text-sm font-semibold text-[#16150F] disabled:opacity-60"
                >
                  {/* Teks tombol Batal. */}
                  Batal
                </button>
                {/* Tombol Konfirmasi Tolak: handleReject; mati bila alasan kosong. */}
                <button
                  // Saat diklik: handleReject.
                  onClick={handleReject}
                  // Mati bila: loading || !rejectReason.trim().
                  disabled={loading || !rejectReason.trim()}
                  // Kelas tampilan (Tailwind CSS).
                  className="flex h-11 items-center justify-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {/* Ikon: spinner saat menunggu, selain itu silang. */}
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
                  {/* Teks tombol Konfirmasi Tolak. */}
                  Konfirmasi Tolak
                </button>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
    {/* Dialog konfirmasi buang editan (terbuka bila confirmDiscardOpen). */}
    <AlertDialog open={confirmDiscardOpen} onOpenChange={setConfirmDiscardOpen}>
      {/* Isi dialog konfirmasi. */}
      <AlertDialogContent>
        {/* Kepala dialog konfirmasi. */}
        <AlertDialogHeader>
          {/* Judul konfirmasi. */}
          <AlertDialogTitle>Ada editan yang belum disetujui</AlertDialogTitle>
          {/* Penjelasan konfirmasi. */}
          <AlertDialogDescription>
            {/* Catatan draf hanya di sesi browser ini. */}
            Draf tersimpan hanya di sesi browser ini. Simpan untuk nanti agar bisa dipulihkan saat modal dibuka lagi, atau buang editannya.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {/* Kaki dialog konfirmasi: dua tombol. */}
        <AlertDialogFooter>
          {/* Simpan untuk nanti: simpan draf lalu tutup. */}
          <AlertDialogAction onClick={closeAndKeepDraft} className="min-h-11">Simpan untuk nanti</AlertDialogAction>
          {/* Buang editan: hapus draf lalu tutup. */}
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
  emptyLabels, // data pertanyaan yang jawabannya kosong
  settings, // pengaturan agen saat ini
  loadState, // status pemuatan pengaturan
  onSaved, // callback sesudah pengaturan tersimpan
  onClose, // callback menutup dialog induk
  fallback, // tampilan cadangan (tautan ke halaman pengaturan)
// Penutup destruktur parameter; lanjut ke tipe props.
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
// Penutup tipe props dan awal isi fungsi.
}) {
  // useId: id unik yang stabil per instance komponen (misalnya ":r3:"). Dipakai sebagai awalan id elemen supaya label,
  // input, dan pesan galat saling terhubung (htmlFor, aria-labelledby, aria-describedby) dan tidak bentrok bila ada dua
  // komponen sejenis di halaman.
  const idBase = useId()
  // Empat state form: values = ketikan per kolom (kunci PersonalFieldKey, nilai teks; Partial berarti tidak semua kunci
  // harus ada); errors = pesan galat per kolom; saving = sedang PUT; saved = sudah tersimpan (menampilkan pesan sukses);
  // saveError = galat umum di bawah form.
  const [values, setValues] = useState<Partial<Record<PersonalFieldKey, string>>>({})
  const [errors, setErrors] = useState<Partial<Record<PersonalFieldKey, string>>>({}) // galat per field
  const [saving, setSaving] = useState(false) // true saat menyimpan
  const [saved, setSaved] = useState(false) // true sesudah berhasil menyimpan
  const [saveError, setSaveError] = useState('') // pesan galat umum penyimpanan
  // Fokus pasca-simpan (REQ-053): savedRef menunjuk paragraf pesan "Tersimpan". useRef<HTMLParagraphElement>(null) =
  // kotak penyimpan elemen <p>, diisi React lewat atribut ref saat paragraf itu muncul.
  // STATUS REQ-053: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/reviewPolish.test.ts, e2e approvals.spec) | E2E BELUM
  // Sesudah tersimpan, isian dan tombol Simpan hilang (kolomnya tidak kosong lagi): fokus dipindah ke kabar tersimpan,
  // bukan jatuh ke body (review REQ-053).
  const savedRef = useRef<HTMLParagraphElement>(null)
  // Efek: tiap kali `saved` berubah menjadi true, pindahkan fokus keyboard ke pesan tersimpan. `?.` mencegah galat bila
  // paragraf belum ada. Paragraf diberi tabIndex -1 agar bisa difokuskan lewat kode (tidak lewat tombol Tab).
  useEffect(() => {
    if (saved) savedRef.current?.focus() // setelah tersimpan, pindahkan fokus ke pesan sukses (untuk pembaca layar)
  }, [saved]) // dependency: jalankan saat saved berubah

  // Penjaga render (early return), semuanya SESUDAH hook. Kondisi 1: tidak ada kolom yang jelas dipetakan, atau gagal memuat
  // pengaturan -> tampilkan `fallback`. `<>{fallback}</>` = fragment pembungkus nilai ReactNode.
  if (personalFieldKeys(emptyLabels).length === 0 || loadState === 'error') return <>{fallback}</>
  // Kondisi 2: pengaturan belum siap ('idle' atau 'loading') -> penanda memuat. role="status" dan aria-live="polite" membuat
  // pembaca layar membacakan perubahan teks ini tanpa menginterupsi.
  if (loadState !== 'ready') {
    return ( // keadaan memuat: kembalikan kotak status
      // Wadah.
      <div
        // Penanda untuk tes otomatis.
        data-testid="approval-personal-data-loading"
        // Atribut aksesibilitas untuk pembaca layar.
        role="status"
        // Atribut aksesibilitas untuk pembaca layar.
        aria-live="polite"
        // Kelas tampilan (Tailwind CSS).
        className="mb-2 flex items-center gap-2 rounded-xl border-2 border-[#16150F]/10 bg-[#F4F1E8] p-3 text-xs text-[#16150F]/70"
      >
        {/* Ikon spinner kecil. */}
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
        {/* Teks "memuat pengaturan". */}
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
  // KONSEP: form kecil di dalam dialog agar pengguna bisa mengisi data pribadi (mis. kewarganegaraan, visa) yang kosong tanpa meninggalkan halaman persetujuan. Hanya pengguna yang mengisinya; agen tidak mengarang fakta pribadi. Alur: validasi lokal -> PUT /api/automation/settings lewat automationApi.updateSettings -> onSaved memperbarui state induk.
  // Contoh ilustrasi input: values { require_visa: "Tidak" }. Contoh patch yang dikirim: { require_visa: "Tidak" } dan hasil: setSaved(true), pesan sukses. Bila gagal: ApiError (401, 5xx) -> setSaveError(pesan Indonesia), isian tetap di form supaya bisa dicoba lagi.
  // Kalau diubah: bila event.preventDefault() dihapus, form HTML memuat ulang halaman dan isian hilang; bila validatePersonalValues dilewati, nilai tak sah (terlalu panjang atau kosong) bisa masuk ke pengaturan.
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    // Cegah perilaku bawaan form HTML (kirim dan muat ulang halaman); semua penyimpanan lewat JavaScript di bawah.
    event.preventDefault()
    if (saving) return // cegah kirim ganda
    setSaved(false) // sembunyikan pesan sukses lama
    setSaveError('') // hapus galat lama
    // validatePersonalValues mengembalikan objek { kolom: pesanGalat } hanya untuk kolom yang terisi dan tidak valid (telepon: 6
    // sampai 15 angka; kode pos: huruf, angka, spasi, tanda hubung; lainnya: wajib huruf dan batas panjang). Objek kosong = valid.
    const found = validatePersonalValues(fields, values)
    setErrors(found) // tampilkan galat per field
    // Cari kolom pertama (urutan tampil) yang punya galat. `found[f.key]` bernilai teks bila ada galat, sehingga dianggap benar.
    const firstInvalid = fields.find((f) => found[f.key])
    if (firstInvalid) { // ada isian tidak sah
      // Pindahkan fokus ke input pertama yang salah. Id elemen dibentuk sama seperti di JSX: `${idBase}-${key}`. `?.` mencegah galat
      // bila elemen tidak ditemukan.
      document.getElementById(`${idBase}-${firstInvalid.key}`)?.focus()
      return // berhenti; fokus sudah dipindah ke field pertama yang salah
    }
    // patch: objek { kolom: nilaiBersih } hanya untuk kolom yang diisi; spasi ganda diringkas jadi satu dan ujung dipangkas.
    const patch = buildPersonalPatch(fields, values)
    // Object.keys(patch) berisi nama kolom yang ada; panjang nol artinya pengguna belum mengisi satu pun kolom.
    if (Object.keys(patch).length === 0) {
      setSaveError(PERSONAL_FORM_TEXT.nothingToSave) // tidak ada perubahan: beri tahu pengguna
      return // berhenti
    }
    setSaving(true) // tandai menyimpan
    // Simpan ke server. PUT /api/automation/settings hanya memperbarui kolom yang ada di patch (menurut komentar di atas fungsi).
    try {
      await automationApi.updateSettings(patch) // kirim pengaturan ke backend (PUT /api/automation/settings)
      onSaved(patch) // beri tahu induk agar state ikut diperbarui
      setSaved(true) // tampilkan pesan sukses
    // Gagal simpan (jaringan atau respons error): tampilkan pesan, form tetap terbuka beserta ketikan pengguna.
    } catch (error) {
      setSaveError(describeApiError(error, PERSONAL_FORM_TEXT.saveFailed)) // tampilkan galat dengan pesan cadangan
    // Selalu dijalankan.
    } finally {
      setSaving(false) // selalu jalan: lepas penanda menyimpan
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
    // Komponen form.
    <form
      // Penanda untuk tes otomatis.
      data-testid="approval-personal-data-form"
      // Atribut aksesibilitas untuk pembaca layar.
      aria-labelledby={`${idBase}-title`}
      // Matikan validasi bawaan browser; validasi dilakukan kode.
      noValidate
      // Saat form dikirim: jalankan submit.
      onSubmit={submit}
      // Kelas tampilan (Tailwind CSS).
      className="mb-2 rounded-xl border-2 border-[#D9741A]/40 bg-[#D9741A]/10 p-3 text-xs text-[#16150F]"
    >
      {/* Judul form data pribadi. */}
      <h5 id={`${idBase}-title`} className="mb-1 text-sm font-semibold">
        {/* Teks judul. */}
        {PERSONAL_FORM_TEXT.title}
      </h5>
      {/* Pengantar form, hanya bila ada field yang perlu diisi. */}
      {fields.length > 0 && <p className="mb-3">{PERSONAL_FORM_TEXT.intro}</p>}
      {/* Daftar field, hanya bila ada. */}
      {fields.length > 0 && (
        // Wadah (kelas Tailwind).
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {/* Satu field per data pribadi yang belum terisi. */}
          {fields.map((field) => {
            const id = `${idBase}-${field.key}` // id unik tiap input dari idBase dan kunci field
            const error = errors[field.key] // pesan galat field ini (bila ada)
            return ( // kembalikan satu blok field
              // Wadah (key unik untuk React; kelas Tailwind).
              <div key={field.key} className="min-w-0">
                {/* Label field. */}
                <label htmlFor={id} className="mb-1 block font-semibold">
                  {/* Teks label. */}
                  {field.label}
                </label>
                {/* Input field. Controlled input: value dari state values, onChange memperbarui state dan menghapus galat field itu; atribut aria menghubungkan galat atau keterangan. */}
                <input
                  // ID elemen (dipakai label atau aria).
                  id={id}
                  // Nama kolom.
                  name={field.key}
                  // Penanda untuk tes otomatis.
                  data-testid={`personal-field-${field.key}`}
                  // Jenis input dari definisi kolom.
                  type={field.type}
                  // Jenis papan ketik.
                  inputMode={field.inputMode}
                  // Petunjuk isi otomatis browser.
                  autoComplete={field.autoComplete}
                  // Batas atribut input.
                  maxLength={field.maxLength}
                  // Teks petunjuk saat kosong.
                  placeholder={field.placeholder}
                  // Nilai terkendali dari state: values[field.key] ?? ''.
                  value={values[field.key] ?? ''}
                  // Saat isian berubah:
                  onChange={(e) => {
                    // Ambil nilai baru.
                    const next = e.target.value
                    // Perbarui nilai di state sesuai kunci kolom.
                    setValues((prev) => ({ ...prev, [field.key]: next }))
                    // Hapus galat kolom ini bila ada.
                    if (errors[field.key]) setErrors((prev) => ({ ...prev, [field.key]: undefined }))
                  }}
                  // Atribut aksesibilitas untuk pembaca layar.
                  aria-invalid={error ? true : undefined}
                  // Atribut aksesibilitas untuk pembaca layar.
                  aria-describedby={error ? `${id}-error` : `${id}-for`}
                  // Kelas tampilan (Tailwind CSS).
                  className={`min-h-11 w-full rounded-lg border-2 bg-white px-3 text-sm focus:border-[#0A5BE0] focus:outline-none ${
                    error ? 'border-red-400' : 'border-[#16150F]/15'
                  }`}
                />
                {/* Keterangan formulir mana yang memakai isian ini. */}
                <p id={`${id}-for`} className="mt-1 break-words text-[#16150F]/60">
                  {/* Teks awalan dan daftar nama kolom formulir. */}
                  {PERSONAL_FORM_TEXT.formLabelsPrefix} {field.formLabels.join(', ')}
                </p>
                {/* Galat field, hanya bila ada. */}
                {error && (
                  // Paragraf (pesan galat atau peringatan (role alert); kelas Tailwind).
                  <p id={`${id}-error`} role="alert" className="mt-1 font-semibold text-red-700">
                    {/* Isi galat. */}
                    {error}
                  </p>
                )}
              </div>
            )
          })}
        </div>
      )}
      {/* Baris tombol Simpan dan tautan ke halaman pengaturan. */}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        {/* Tombol Simpan hanya bila ada field yang perlu diisi. */}
        {fields.length > 0 && (
          // Tombol.
          <button
            // Jenis input: submit.
            type="submit"
            // Mati bila: saving.
            disabled={saving}
            // Kelas tampilan (Tailwind CSS).
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0A5BE0] px-4 text-sm font-semibold text-white transition hover:bg-[#0256d3] disabled:opacity-60 sm:w-auto"
          >
            {/* Spinner saat menyimpan. */}
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {/* Teks tombol sesuai keadaan. */}
            {saving ? PERSONAL_FORM_TEXT.saving : PERSONAL_FORM_TEXT.save}
          </button>
        )}
        {/* Tautan ke halaman Pengaturan Agen untuk mengisi semua data pribadi. */}
        <Link
          // Tujuan tautan: "/automation-settings".
          to="/automation-settings"
          // Parameter pencarian: asal dari halaman persetujuan.
          search={{ dari: 'persetujuan' }}
          // Saat diklik: onClose.
          onClick={onClose}
          // Kelas tampilan (Tailwind CSS).
          className="inline-flex min-h-11 items-center font-semibold text-[#0A5BE0] underline"
        >
          {/* Teks tautan. */}
          {PERSONAL_FORM_TEXT.openSettings}
        </Link>
      </div>
      {/* Galat penyimpanan, hanya bila ada. */}
      {saveError && (
        // Paragraf (pesan galat atau peringatan (role alert); penanda tes approval-personal-data-error; kelas Tailwind).
        <p role="alert" data-testid="approval-personal-data-error" className="mt-2 font-semibold text-red-700">
          {/* Isi galat. */}
          {saveError}
        </p>
      )}
      {/* Wilayah status: pembaca layar membacakan perubahan isinya. */}
      <div role="status" aria-live="polite">
        {/* Pesan sukses, hanya sesudah tersimpan. */}
        {saved && (
          // Paragraf (penanda tes approval-personal-data-saved; kelas Tailwind).
          <p ref={savedRef} tabIndex={-1} data-testid="approval-personal-data-saved" className="mt-2 font-semibold text-emerald-800 focus:outline-none">
            {/* Teks pesan sukses. */}
            {PERSONAL_FORM_TEXT.saved}
          </p>
        )}
      </div>
    </form>
  )
}

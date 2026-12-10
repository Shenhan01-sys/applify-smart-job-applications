/**
 * src/routes/applications.tsx : halaman LAMARAN SAYA (URL: /applications). Menampilkan semua draf dan lamaran pengguna
 * dalam dua tampilan: papan Kanban (kolom per status, kartu bisa diseret) dan daftar. Dari kartu atau baris, pengguna
 * membuka jendela detail berisi surat lamaran AI, skill yang disorot, catatan strategi, status agen, bukti pengiriman,
 * tombol ajukan ke persetujuan, serta catatan hasil (wawancara, tawaran, ditolak) dan penanda tindak lanjut.
 *
 * ROUTING BERBASIS FILE
 * Nama file `applications.tsx` di src/routes otomatis menjadi URL `/applications` (daftar rute dibuat generator ke
 * src/routeTree.gen.ts, mirip routes/web.php Laravel tetapi tanpa ditulis tangan). `beforeLoad` bertindak seperti
 * middleware `auth`: tanpa sesi login, pengguna dialihkan ke /login.
 *
 * POSISI DI ALUR APPLIFY
 * Langkah "pantau status" sesudah Lamar dengan AI (src/components/AIApplyModal.tsx) dan Setujui (src/routes/approvals.tsx).
 * Memanggil:
 *   - src/services/aiApplicationService.ts : `getApplications`, `updateStatus`, `markFollowUpSent`, `updateCompanyResponse`
 *     (tabel `ai_applications` lewat Supabase).
 *   - src/services/formGapService.ts : `getApplyState` membaca log percobaan agen (isian kosong, hasil, bukti).
 *   - src/services/approvalService.ts : `requestApprovalForDraft` dan `getPendingApprovalFor` (backend Fastify, /api/approvals).
 *   - src/services/automationApi.ts : `getApprovalHistory` untuk tahu persetujuan mana yang masih berlaku.
 *   - src/components/QueuePanel.tsx (antrean agen), AgentEvidence, AgentManualSubmit, OutcomeActions (kartu bantu).
 *   - Banyak fungsi murni di src/lib (dashboardStats, needsCheck, boardDnd, formGaps, applicationAttempts, followUp,
 *     manualSubmit, staleAttempt, applicationFilters, applicationCards, statusLabels, agentApplyStatus).
 * Dites oleh: tests/applicationsPage.test.ts, tests/boardDnd.test.ts, tests/gel6ApplicationTracking.test.ts, tests/needsCheck.test.ts
 * dan lainnya (beberapa membaca file ini sebagai teks, jadi komentar baru tidak boleh memuat pola yang dilarang tes).
 *
 * ANALOGI LARAVEL
 * Satu file = view Blade + Controller kecil. `aiApplicationService.getApplications()` ~ `AiApplication::with('job')->get()`.
 * Kolom Kanban ~ `groupBy('status')` pada koleksi. State React (useState) ~ properti Livewire: bila berubah, tampilan
 * digambar ulang tanpa memuat ulang halaman.
 *
 * DAFTAR ISI
 *   - Route, isMockMode, statusConfig, jobOf, ApprovalUi : rute dan konstanta pembantu.
 *   - FormGapBadge, FillYourselfBadge, NeedsCheckBadge, DuplicateNote : lencana kecil di kartu.
 *   - DraggableKanbanCard, DroppableColumn : kartu yang bisa diseret dan kolom tujuan (pustaka dnd-kit).
 *   - AppListRow : baris tampilan daftar.
 *   - AppsPage : komponen halaman (diekspor). Bagian utamanya:
 *       loadApplications, reloadAfterApply : memuat daftar.
 *       efek skill profil, efek persetujuan, efek log agen : data pelengkap.
 *       moveApplication, handleDragStart, handleDragEnd : memindah status (kartu dipindah dulu, dikembalikan bila gagal).
 *       handleRequestApproval : mengajukan draf ke antrean persetujuan.
 *       handleFollowUp, handleSaveCompanyResponse : catatan tindak lanjut dan hasil.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Apa yang terjadi bila kartu diseret ke kolom lain tetapi penyimpanan ke database gagal?
 *   J: `moveApplication` memakai "optimistic update": kartu dipindah di layar dulu supaya terasa cepat, lalu status
 *      disimpan. Bila gagal, status dikembalikan ke nilai semula dan toast galat muncul.
 *   T: Kenapa kolom "Terkirim" tidak bisa dijatuhi kartu secara manual?
 *   J: Status itu hanya boleh diisi Applify (agen atau email) sebagai bukti nyata terkirim. `dropIntoSubmittedBlocked`
 *      mencegahnya dan dialog menjelaskan alasannya.
 *   T: Apakah halaman ini bisa mengirim lamaran?
 *   J: Tidak. Tombol "Ajukan ke Persetujuan" hanya memasukkan draf ke antrean persetujuan; lamaran baru dikerjakan agen
 *      sesudah pengguna menyetujuinya di /approvals.
 *   T: Apa fungsi variabel `alive` pada beberapa useEffect?
 *   J: Penanda pembatalan. Bila komponen sudah ditutup atau efek dijalankan ulang sebelum jawaban jaringan tiba, hasilnya
 *      tidak dipakai (mencegah mengubah state yang sudah tidak relevan).
 */

// createFileRoute = membuat rute berbasis file; redirect = mengalihkan halaman; Link = tautan internal tanpa muat ulang halaman.
import { createFileRoute, redirect, Link } from "@tanstack/react-router";
// Hook React. useState = variabel yang bila berubah menggambar ulang layar; useEffect = kode yang jalan sesudah layar digambar
// dan saat dependensinya berubah; useCallback = menyimpan fungsi agar identitasnya tetap sama; useMemo = menyimpan hasil
// hitungan agar tidak diulang bila masukannya sama.
import { useState, useEffect, useCallback, useMemo } from "react";
// createPortal = menggambar elemen di luar pohon komponen (di sini ke <body>) supaya posisi `fixed` tidak ikut tergeser animasi induk.
import { createPortal } from "react-dom";
// Klien Supabase bersama; di file ini dipakai untuk memeriksa sesi (beforeLoad) dan mengambil pengguna aktif.
import { supabase } from "@/lib/supabase";
// Kerangka halaman aplikasi (menu samping dan kepala).
import AppShell from "@/components/app/AppShell";
// aiApplicationService = akses tabel `ai_applications`; APPLICATION_STATUSES = urutan status kolom papan; tipe data lamaran dan status.
import { aiApplicationService, APPLICATION_STATUSES, type AIApplicationData, type ApplicationStatus } from "@/services/aiApplicationService";
// Data lamaran contoh untuk mode demo (VITE_MOCK_MODE).
import { mockAIApplications } from "@/mocks/mockData";
// Panel antrean tugas agen di bawah papan.
import { QueuePanel } from "@/components/QueuePanel";
// Layar galat dengan tombol Coba lagi.
import { ErrorState } from "@/components/ErrorState";
// describeError = mengubah galat menjadi pesan Indonesia yang ramah pengguna.
import { describeError } from "@/lib/authErrors";
// Label status berbahasa Indonesia (kode status di database tetap Inggris: draft, ready, submitted, ...).
import { FILL_YOURSELF_LABEL, NO_FIELDS_FILLED_TEXT, applicationStatusLabel } from "@/lib/statusLabels";
// canRequestApproval(status) = apakah draf dengan status itu boleh diajukan ke persetujuan.
import { canRequestApproval } from "@/lib/draftApproval";
// Hitungan yang SAMA dengan penghitung di Beranda (dashboard), supaya angka kedua layar konsisten.
import { applicationSentNote, groupByStatus, isApplicationSent, summarizeApplications } from "@/lib/dashboardStats";
// highlightedSkills = menyaring "Skill yang Disorot" terhadap skill profil; profileSkillList = daftar skill profil.
import { highlightedSkills, profileSkillList } from "@/lib/matchScore";
// profileService = akses data profil (dipakai untuk membaca skill profil).
import { profileService } from "@/services/profileService";
// Aturan tampilan kartu: mendeteksi lowongan ganda, label urutan, dan nama lowongan yang aman.
import { duplicateApplications, duplicateLabel, jobDisplay, type DuplicateInfo } from "@/lib/applicationCards";
// Kelas CSS tinggi kolom papan dan daftar kartu.
import { BOARD_COLUMN_CLASS, BOARD_LIST_CLASS } from "@/lib/boardLayout";
// Teks petunjuk data pribadi yang kosong dan label tautan ke Pengaturan Agen.
import { PERSONAL_DATA_LINK_LABEL, personalDataHint } from "@/lib/personalData";
// Aturan murni atas log percobaan agen: percobaan per lamaran, isian terisi, apakah perlu diisi sendiri, tugas terkirim.
import { attemptForApplication, fieldsFilledByQueueJob, needsFillYourself, sentQueueJobIds, type ApplyAttempt, type FormGaps } from "@/lib/formGaps";
// getApplyState = membaca log percobaan agen dari database untuk daftar lowongan (satu panggilan untuk semuanya).
import { getApplyState } from "@/services/formGapService";
// Menampilkan bukti dari agen (tangkapan layar dan isian yang terisi).
import AgentEvidence from "@/components/AgentEvidence";
// Tombol dan panel kirim manual bila agen berhenti sebelum Kirim.
import AgentManualSubmit from "@/components/AgentManualSubmit";
// Teks dan fungsi masa berlaku persetujuan (liveApprovalIds menyaring persetujuan yang masih berlaku).
import { APPROVAL_VALID_TEXT, STALE_APPROVAL_TEXT, liveApprovalIds } from "@/lib/approvalExpiry";
// attemptsForApplications = memisahkan percobaan agen per lamaran (bukan per lowongan) berdasarkan jendela waktu.
import { attemptsForApplications } from "@/lib/applicationAttempts";
// Tombol hasil akhir di kartu (sudah terkirim, tutup, ulangi).
import OutcomeActions from "@/components/OutcomeActions";
// automationApi = pembungkus panggilan HTTP ke backend Fastify.
import { automationApi } from "@/services/automationApi";
// describeLogOutcome = menerjemahkan log percobaan terakhir menjadi label, petunjuk, dan nada (terkirim, belum terverifikasi, dst.).
import { describeLogOutcome } from "@/lib/agentApplyStatus";
// Fakta log agen dan pemeriksa apakah ada bukti yang layak ditampilkan.
import { hasAgentEvidence, type AgentLogFacts } from "@/lib/agentEvidence";
// Penentu apakah agen menunggu kode keamanan dari email.
import { awaitingCodeState } from "@/lib/securityCode";
// Label dan aturan status "Perlu dicek": situs meminta kode keamanan email yang tidak sampai ke agen.
import {
  // NEEDS_CHECK_APPROVALS_LABEL: tulisan tombol "Buka Persetujuan".
  NEEDS_CHECK_APPROVALS_LABEL,
  // NEEDS_CHECK_BOARD_COLUMN: kolom papan tempat kartu "Perlu dicek" ditampilkan (nilainya "follow_up").
  NEEDS_CHECK_BOARD_COLUMN,
  // NEEDS_CHECK_HEADING: judul bagian "Perlu dicek" di jendela detail.
  NEEDS_CHECK_HEADING,
  // NEEDS_CHECK_INTRO: kalimat penjelasan mengapa lamaran perlu dicek.
  NEEDS_CHECK_INTRO,
  // NEEDS_CHECK_LABEL: tulisan lencana "Perlu dicek".
  NEEDS_CHECK_LABEL,
  // NEEDS_CHECK_OPEN_FORM_LABEL: tulisan tombol "Buka formulir lowongan".
  NEEDS_CHECK_OPEN_FORM_LABEL,
  // NEEDS_CHECK_STEPS: daftar langkah yang harus dilakukan pengguna.
  NEEDS_CHECK_STEPS,
  // boardColumnOf: menentukan kolom papan sebuah lamaran (kartu Perlu dicek masuk kolom follow_up).
  boardColumnOf,
  // groupForBoard: mengelompokkan lamaran per kolom papan.
  groupForBoard,
  // isNeedsCheckApplication: apakah lamaran ini berstatus Perlu dicek.
  isNeedsCheckApplication,
// Fungsi penanda lamaran yang perlu diperiksa manual, dari src/lib/needsCheck.
} from "@/lib/needsCheck";
// questionsToAnswer = daftar pertanyaan wajib yang belum bisa dijawab agen.
import { questionsToAnswer } from "@/lib/formQuestions";
// Aturan tindak lanjut: lencana jatuh tempo, status sesudah ditandai, dan lencana "sudah ditindaklanjuti".
import {
  // FOLLOW_UP_DONE_LABEL: teks lencana "sudah ditindaklanjuti".
  FOLLOW_UP_DONE_LABEL,
  // followUpBadge: lencana jatuh tempo follow-up.
  followUpBadge,
  // nextStatusAfterFollowUpSent: status yang dipakai sesudah ditandai sudah follow-up.
  nextStatusAfterFollowUpSent,
  // showFollowUpDoneBadge: apakah lencana "sudah ditindaklanjuti" perlu tampil.
  showFollowUpDoneBadge,
// Fungsi dan teks pengingat tindak lanjut, dari src/lib/followUp.
} from "@/lib/followUp";
// Aturan kirim manual: apakah ditandai terkirim manual, keadaan tombol manual, dan pembersih URL lowongan.
import { isManualSent, manualSubmitState, safeJobUrl } from "@/lib/manualSubmit";
// Catatan untuk percobaan agen lama yang sudah tidak relevan.
import { STALE_ATTEMPT_TOGGLE_LABEL, staleAttemptNote } from "@/lib/staleAttempt";
// Pencarian dan penyaringan lamaran, serta tag hasil (Wawancara, Tawaran, dst.) di dalam catatan.
import { applyOutcomePreset, extractOutcomeTag, filterApplications, OUTCOME_PRESETS, type OutcomePreset } from "@/lib/applicationFilters";
// approvalService = mengajukan draf ke antrean persetujuan lewat backend; getPendingApprovalFor = apakah draf sudah menunggu.
import { describeApprovalError, getPendingApprovalFor, requestApprovalForDraft } from "@/services/approvalService";
// Dialog (jendela modal) gaya shadcn/ui di atas Radix: Esc menutup, fokus terkunci, dibaca pembaca layar.
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
// toast dari pustaka sonner = notifikasi kecil di pojok layar.
import { toast } from "sonner";
// Pustaka @dnd-kit/core untuk seret dan lepas: DndContext (pembungkus), sensor (mouse, sentuhan, keyboard),
// useDraggable dan useDroppable (menandai kartu dan kolom), DragOverlay (kartu bayangan yang mengikuti penunjuk).
import { DndContext, DragOverlay, MouseSensor, TouchSensor, KeyboardSensor, useSensor, useSensors, type DragEndEvent, type DragStartEvent, useDraggable, useDroppable } from "@dnd-kit/core";
// Konstanta dan fungsi murni papan: ambang seretan, teks aksesibilitas, deteksi tabrakan, hasil seret, dan larangan
// menjatuhkan kartu ke kolom Terkirim.
import {
  // BOARD_MOUSE_CONSTRAINT: syarat mouse mulai menyeret (bergeser 8 piksel).
  BOARD_MOUSE_CONSTRAINT,
  // BOARD_ROLE_DESCRIPTION: teks peran kartu untuk pembaca layar.
  BOARD_ROLE_DESCRIPTION,
  // BOARD_SCREEN_READER_INSTRUCTIONS: petunjuk pembaca layar cara memindah kartu.
  BOARD_SCREEN_READER_INSTRUCTIONS,
  // BOARD_TOUCH_CONSTRAINT: syarat sentuhan mulai menyeret (ditahan 250 ms).
  BOARD_TOUCH_CONSTRAINT,
  // SUBMITTED_BLOCKED_TEXT: teks dialog saat kartu dijatuhkan ke kolom Terkirim.
  SUBMITTED_BLOCKED_TEXT,
  // boardAnnouncements: pengumuman aksesibilitas selama menyeret.
  boardAnnouncements,
  // boardCollisionDetection: aturan memilih kolom tujuan.
  boardCollisionDetection,
  // dragEndMove: menentukan perpindahan status dari akhir seretan.
  dragEndMove,
  // dropIntoSubmittedBlocked: true bila kartu tidak boleh dijatuhkan ke Terkirim.
  dropIntoSubmittedBlocked,
// Aturan seret-lepas papan (kolom mana yang boleh dituju), dari src/lib/boardDnd.
} from "@/lib/boardDnd";
// Ikon dari pustaka lucide-react.
import {
  // LayoutGrid: ikon tampilan papan.
  LayoutGrid,
  // List: ikon tampilan daftar.
  List,
  // Bot: ikon robot (AI).
  Bot,
  // Clock: ikon jam.
  Clock,
  // CheckCircle2: ikon centang bulat.
  CheckCircle2,
  // Send: ikon kirim.
  Send,
  // Mail: ikon surat.
  Mail,
  // Loader2: ikon spinner.
  Loader2,
  // FileText: ikon dokumen.
  FileText,
  // Zap: ikon petir.
  Zap,
  // AlertCircle: ikon tanda seru.
  AlertCircle,
  // X: ikon silang.
  X,
  // GripVertical: ikon pegangan seret.
  GripVertical,
  // Search: ikon kaca pembesar.
  Search,
  // ShieldCheck: ikon perisai centang.
  ShieldCheck,
  // ChevronDown: ikon panah bawah.
  ChevronDown,
// Semua ikon di atas dari pustaka lucide-react.
} from "lucide-react";
// loginSearchWithRedirect = menyusun `?redirect=<alamat asal>` agar sesudah login pengguna kembali ke halaman ini.
import { loginSearchWithRedirect } from "@/lib/authRedirect";

// isMockMode : true bila build memakai data demo (VITE_MOCK_MODE="true"). Dibaca saat dipanggil.
const isMockMode = () => import.meta.env.VITE_MOCK_MODE === "true";

/**
 * Route : rute `/applications`. `beforeLoad` memeriksa sesi login (kecuali mode demo) dan mengalihkan ke /login bila
 * tidak ada; `head` mengatur judul tab; `component` = AppsPage (fungsi dideklarasikan di bawah; fungsi biasa "terangkat"
 * sehingga boleh dipakai sebelum barisnya).
 */
// Mendaftarkan rute /applications (pembuat rute lalu objek opsi).
export const Route = createFileRoute("/applications")({
  // beforeLoad = penjaga login yang jalan sebelum halaman digambar.
  beforeLoad: async ({ location }) => {
    // Mode demo tidak butuh login.
    if (isMockMode()) return;
    // Baca sesi login dari klien Supabase (destructuring bersarang).
    const { data: { session } } = await supabase.auth.getSession();
    // Tanpa sesi: lempar redirect ke /login membawa alamat asal.
    if (!session) throw redirect({ to: "/login", search: loginSearchWithRedirect(location) });
  },
  // head: judul tab browser.
  head: () => ({ meta: [{ title: "Lamaran Saya — Applify" }] }),
  // component: fungsi penggambar halaman (AppsPage).
  component: AppsPage,
});

// statusConfig (di bawah): peta status -> warna lencana (`color`), warna titik kepala kolom (`dot`), dan ikon.
// Kode status tetap bahasa Inggris di database; hanya label tampilannya yang Indonesia (statusLabels.ts).
// `dot`: penanda warna kecil di kepala kolom papan (REQ-049: kepala kolom tidak lagi berupa blok warna penuh).
const statusConfig: Record<string, { color: string; dot: string; icon: any }> = {
  // draft: abu-abu, ikon dokumen.
  draft: { color: "bg-[#6B6B6B] text-white", dot: "bg-[#6B6B6B]", icon: FileText },
  // ready: biru, ikon centang.
  ready: { color: "bg-[#0A5BE0] text-white", dot: "bg-[#0A5BE0]", icon: CheckCircle2 },
  // submitted: kuning-hijau, ikon kirim.
  submitted: { color: "bg-[#D2F801] text-[#16150F]", dot: "bg-[#A3C200]", icon: Send },
  // follow_up: oranye, ikon surat.
  follow_up: { color: "bg-[#B45309] text-white", dot: "bg-[#B45309]", icon: Mail },
  // responded: hijau, ikon centang.
  responded: { color: "bg-green-700 text-white", dot: "bg-green-700", icon: CheckCircle2 },
  // closed: abu-abu, ikon silang.
  closed: { color: "bg-[#6B6B6B] text-white", dot: "bg-[#A3A3A3]", icon: X },
};

// jobOf : mengambil data lowongan yang menempel pada satu lamaran (properti `jobs` hasil join `select("*, jobs(*)")` di aiApplicationService.getApplications). Dibaca lewat cast `as any`
// karena properti itu tidak ada di tipe AIApplicationData.
const jobOf = (app: AIApplicationData) => (app as any).jobs as { title?: string; company?: string; platform_source?: string | null; external_url?: string | null } | undefined;

// ApprovalUi (di bawah): "discriminated union" keadaan tombol persetujuan di jendela detail: idle, checking, none, pending (membawa id), unknown.
// Persetujuan untuk draf yang dibuka di jendela detail: belum diperiksa, sedang diperiksa, belum ada, sudah menunggu,
// atau antreannya tidak bisa diperiksa (tombol tetap ada; pengajuan memeriksa lagi dan melaporkan galatnya sendiri).
type ApprovalUi = { state: "idle" } | { state: "checking" } | { state: "none" } | { state: "pending"; id: string } | { state: "unknown" };

// FormGapBadge : lencana kuning "Perlu dilengkapi" (jumlah isian wajib yang masih kosong). `sr-only` = teks hanya untuk pembaca layar.
// Lencana untuk lamaran "Siap dikirim" yang formulirnya masih punya isian wajib kosong (dari log percobaan agen).
function FormGapBadge({ gaps }: { gaps: FormGaps }) {
  // Teks jumlah isian wajib yang masih kosong (`remaining` = larik isian kosong).
  const detail = `${gaps.remaining.length} isian wajib masih kosong`;
  // Kembalikan lencana.
  return (
    // Lencana kuning; `title` jadi tooltip.
    <span title={detail} className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-2 py-1 text-xs font-medium text-[#92400E]">
      {/* Ikon tanda seru, disembunyikan dari pembaca layar. */}
      <AlertCircle className="h-3 w-3" aria-hidden="true" />
      Perlu dilengkapi
      {/* Teks tambahan hanya untuk pembaca layar (sr-only). */}
      <span className="sr-only">: {detail}</span>
    </span>
  );
}

// FillYourselfBadge : lencana "Isi sendiri di situs", saat agen tidak berhasil mengisi satu isian pun.
// Lencana bila agen tidak berhasil mengisi satu isian pun (halaman mungkin meminta masuk): lamaran belum
// terkirim, pengguna mengisi sendiri di situs lowongan. Dasarnya log percobaan terbaru (reason no_fields_filled).
function FillYourselfBadge() {
  // Komponen tanpa props: selalu menggambar lencana yang sama.
  return (
    // Lencana kuning; `title` jadi tooltip.
    <span title={NO_FIELDS_FILLED_TEXT} className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-2 py-1 text-xs font-medium text-[#92400E]">
      {/* Ikon tanda seru. */}
      <AlertCircle className="h-3 w-3" aria-hidden="true" />
      {/* Tulisan lencana. */}
      {FILL_YOURSELF_LABEL}
      {/* Teks tambahan hanya untuk pembaca layar. */}
      <span className="sr-only">: {NO_FIELDS_FILLED_TEXT}</span>
    </span>
  );
}

// NeedsCheckBadge : lencana "Perlu dicek" (kode keamanan email tidak sampai ke agen).
// Lencana "Perlu dicek": situs lowongan meminta kode keamanan lewat email dan kodenya tidak sampai ke agen (lib/needsCheck.ts).
// Kartunya berstatus ready di database dan ditampilkan di kolom Perlu tindak lanjut.
function NeedsCheckBadge() {
  // Komponen tanpa props untuk lencana "perlu dicek".
  return (
    // Lencana kuning; data-testid hanya untuk tes otomatis; title = tooltip penjelasan.
    // data-testid: Penanda untuk tes otomatis.
    // title: Teks yang muncul saat lencana disorot.
    // className: Kelas tampilan.
    <span
      data-testid="needs-check-badge"
      title={NEEDS_CHECK_INTRO}
      className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-2 py-1 text-xs font-medium text-[#92400E]"
    >
      {/* Ikon tanda seru. */}
      <AlertCircle className="h-3 w-3" aria-hidden="true" />
      {/* Tulisan lencana. */}
      {NEEDS_CHECK_LABEL}
      {/* Teks tambahan hanya untuk pembaca layar. */}
      <span className="sr-only">: {NEEDS_CHECK_INTRO}</span>
    </span>
  );
}

// DuplicateNote : catatan kecil urutan dan waktu bila lowongan yang sama punya lebih dari satu lamaran. Mengembalikan null bila tidak ada info.
// Baris kecil untuk kartu yang lowongannya muncul lebih dari sekali: urutan dan waktu dibuat (lib/applicationCards.ts).
function DuplicateNote({ info, className = "" }: { info?: DuplicateInfo; className?: string }) {
  // Tanpa info duplikat, tidak menampilkan apa pun.
  if (!info) return null;
  // Satu baris kecil berisi urutan dan waktu pembuatan.
  return <p className={`text-xs text-muted-foreground/80 ${className}`}>{duplicateLabel(info)}</p>;
}

/**
 * DraggableKanbanCard : satu kartu lamaran di papan, bisa diseret.
 * Props : `app` (data lamaran), `gaps` (isian kosong), `fillYourself`, `needsCheck`, `duplicate` (info lowongan ganda),
 * `onOpen` (membuka jendela detail). Mengembalikan JSX.
 * `useDraggable` dari dnd-kit memberi `attributes` dan `listeners` (ditempel ke area seret), `setNodeRef` (mengaitkan elemen),
 * dan `isDragging` (kartu asal dibuat setengah transparan; yang mengikuti penunjuk adalah DragOverlay). Tombol pembuka detail
 * di kartu menghentikan perambatan kejadian mouse, sentuh, dan keyboard supaya menekannya tidak memulai seretan.
 */
function DraggableKanbanCard({ app, gaps, fillYourself, needsCheck, duplicate, onOpen }: { app: AIApplicationData; gaps?: FormGaps; fillYourself?: boolean; needsCheck?: boolean; duplicate?: DuplicateInfo; onOpen: () => void }) {
  // useDraggable: menandai kartu ini bisa diseret; mengembalikan atribut, pendengar, referensi elemen, dan status isDragging.
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: app.id, data: app, attributes: { roleDescription: BOARD_ROLE_DESCRIPTION } });
  // Kartu asal tetap di tempat dan memudar; yang mengikuti penunjuk hanya DragOverlay (tanpa transform di sini).
  const style = { opacity: isDragging ? 0.5 : 1 };
  // job: data lowongan yang menempel pada lamaran.
  const job = jobOf(app);
  // followUp: lencana jatuh tempo follow-up (atau null).
  const followUp = followUpBadge(app);

  // outcome: tag hasil di catatan (Wawancara, Tawaran, dan sebagainya) bila ada.
  const outcome = extractOutcomeTag(app.company_response);

  // Tampilan satu kartu di papan Kanban.
  return (
    // Pembungkus kartu; ref dari useDraggable.
    <div ref={setNodeRef} style={style} className="group">
      {/* Kotak kartu. */}
      <div className="rounded-xl bg-white border border-black/[10%] p-3 hover:border-[#0A5BE0]/60 transition relative">
        {/* STATUS REQ-053: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/gel6ApplicationTracking.test.ts, e2e board-touch.spec) | E2E BELUM */}
        {/* touch-manipulation, bukan touch-none: jari di atas kartu tetap bisa menggulir kolom; seretan baru mulai sesudah
            ditahan 250 ms (TouchSensor, BOARD_TOUCH_CONSTRAINT). Review sesi utama REQ-053. */}
        {/* Area yang bisa diseret: atribut dan pendengar dari useDraggable dipasang di sini; tombol detail ada di luarnya. */}
        <div {...attributes} {...listeners} className="cursor-grab active:cursor-grabbing touch-manipulation">
          {/* Bulatan pegangan sebagai petunjuk bahwa kartu bisa diseret; disembunyikan dari pembaca layar. */}
          <div aria-hidden="true" className="absolute -top-1 -right-1 h-5 w-5 rounded-full bg-[#0A5BE0]/10 text-[#0A5BE0] grid place-items-center opacity-0 group-hover:opacity-100 transition">
            {/* Ikon pegangan, muncul saat kartu di-hover. */}
            <GripVertical className="h-3 w-3" />
          </div>
          {/* REQ-049: judul boleh dua baris (sebelumnya terpotong satu baris di kolom sempit); ikon robot dihapus. */}
          {/* Judul lowongan (maksimal dua baris). */}
          <p className="text-sm font-semibold leading-snug line-clamp-2 break-words" title={jobDisplay(job).title}>{jobDisplay(job).title}</p>
          {/* Nama perusahaan. */}
          <p className="text-xs text-muted-foreground mt-0.5 truncate">{jobDisplay(job).company}</p>
          {/* Catatan duplikat bila lowongan sama muncul lebih dari sekali. */}
          <DuplicateNote info={duplicate} className="mt-1 leading-snug" />
          {/* Baris waktu kirim. */}
          <div className="flex items-center gap-1 mt-2 text-xs text-muted-foreground">
            {/* Ikon jam. */}
            <Clock className="h-3 w-3" aria-hidden="true" />
            {/* Teks kapan terkirim. */}
            {applicationSentNote(app)}
          </div>
          {/* Lencana hasil, hanya bila ada tag hasil. */}
          {outcome && (
            // Wadah lencana.
            <div className="mt-2">
              {/* Lencana berwarna: hijau untuk Tawaran, biru untuk Wawancara, merah untuk lainnya. */}
              <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${
                // Warna lencana dipilih menurut hasil: Tawaran hijau.
                outcome === "Tawaran"
                  // hijau
                  ? "bg-green-100 text-green-800"
                  // Wawancara biru keunguan.
                  : outcome === "Wawancara"
                    // biru
                    ? "bg-[#EEF2FF] text-[#3730A3]"
                    // sisanya (Ditolak) merah.
                    : "bg-red-100 text-red-800"
              // Akhir template string kelas.
              }`}>
                {/* Teks hasil. */}
                {outcome}
              </span>
            </div>
          )}
          {/* Lencana "Perlu dilengkapi", hanya untuk status ready yang punya data isian kosong. */}
          {app.status === "ready" && gaps && (
            <div className="mt-2">
              <FormGapBadge gaps={gaps} />
            </div>
          )}
          {/* Lencana "Isi sendiri di situs", hanya bila fillYourself. */}
          {fillYourself && (
            <div className="mt-2">
              <FillYourselfBadge />
            </div>
          )}
          {/* Lencana "Perlu dicek", hanya bila needsCheck. */}
          {needsCheck && (
            // Wadah lencana perlu dicek.
            <div className="mt-2">
              {/* NeedsCheckBadge tanpa props. */}
              <NeedsCheckBadge />
            </div>
          )}
          {/* Lencana jatuh tempo follow-up, hanya bila ada. */}
          {followUp && (
            // Lencana: kuning bila sudah jatuh tempo, biru bila belum; ikon menyesuaikan.
            <div
              className={`mt-2 text-xs px-2 py-1 rounded-full inline-flex items-center gap-1 ${
                // Warna menurut jenis pengingat: kuning bila sudah jatuh tempo, biru bila masih nanti.
                followUp.kind === "due" ? "bg-[#FEF3C7] text-[#92400E]" : "bg-[#EEF2FF] text-[#3730A3]"
              // Akhir template string kelas.
              }`}
            >
              {/* Ikon seru bila jatuh tempo, ikon jam bila belum. */}
              {followUp.kind === "due" ? <AlertCircle className="h-3 w-3" aria-hidden="true" /> : <Clock className="h-3 w-3" aria-hidden="true" />}
              {/* Teks lencana follow-up. */}
              {followUp.label}
            </div>
          )}
          {/* Lencana "sudah ditindaklanjuti", hanya bila berlaku. */}
          {showFollowUpDoneBadge(app) && (
            // Kotak lencana hijau.
            <div className="mt-2 text-xs px-2 py-1 rounded-full inline-flex items-center gap-1 bg-green-100 text-green-800">
              {/* Ikon centang. */}
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              {/* Teks lencana. */}
              {FOLLOW_UP_DONE_LABEL}
            </div>
          )}
          {/* Di bawah area seret: tombol pembuka detail kartu. */}
          {/* type: Bukan tombol kirim form. */}
          {/* onMouseDown: Tombol ini bukan bagian dari seretan: tekan mouse, sentuhan, dan keyboard di sini tidak boleh memulai drag. */}
          {/* className: Kelas tampilan tombol. */}
        </div>
        <button
          type="button"
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          onClick={onOpen}
          className="mt-2 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-[#0A5BE0]/[6%] text-xs font-semibold text-[#0A5BE0] hover:bg-[#0A5BE0]/[12%] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A5BE0]/50"
        >
          Lihat detail
        </button>
      </div>
    </div>
  );
}

/**
 * DroppableColumn : satu kolom status sebagai area tujuan seretan. `useDroppable({ id: status })` membuat kolom ini
 * dikenali sebagai tujuan; `isOver` true saat kartu berada di atasnya (kolom diberi garis biru). `children` = kartu-kartunya.
 */
function DroppableColumn({ status, apps, children }: {
  // Props bertipe: status kolom, daftar lamaran di kolom itu, dan children (kartu yang digambar di dalamnya, setara isi slot di Blade).
  status: string; apps: AIApplicationData[]; children: React.ReactNode;
// Akhir daftar props; berikutnya tipe masing-masing.
}) {
  // useDroppable: menandai kolom ini sebagai tempat menjatuhkan kartu; isOver = true bila kartu sedang di atasnya.
  const { setNodeRef, isOver } = useDroppable({ id: status, data: { status } });
  // config: warna kolom untuk status ini.
  const config = statusConfig[status];
  // Kembalikan kolom.
  return (
    // STATUS REQ-049: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/boardLayout.test.ts) | E2E BELUM
    // Tinggi kolom dibatasi tinggi layar; kepala kolom tetap terlihat dan hanya daftar kartunya yang digulir.
    // Kolom papan: ref dari useDroppable; aria-label menyebut nama kolom dan jumlah lamaran; border berubah biru saat isOver.
    // ref dari pustaka seret-lepas: mendaftarkan elemen ini sebagai tempat menjatuhkan kartu.
    // role: Dibaca sebagai satu kelompok oleh pembaca layar.
    // aria-label: Nama kelompok: label kolom dan jumlah lamaran.
    // className: Kelas dasar kolom, ditambah warna sesuai keadaan.
    <div
      ref={setNodeRef}
      role="group"
      aria-label={`Kolom ${applicationStatusLabel(status)}, ${apps.length} lamaran`}
      className={`${BOARD_COLUMN_CLASS} ${
        // Disorot biru saat ada kartu di atasnya, abu-abu bila tidak.
        isOver ? 'border-[#0A5BE0] bg-[#0A5BE0]/5' : 'border-black/[8%] bg-black/[2.5%]'
      // Akhir template string.
      }`}
    >
      {/* Kepala kolom. */}
      <div className="flex shrink-0 items-center justify-between gap-2 px-2 py-1.5">
        {/* Label kolom boleh dua baris: di layar 1280 kolomnya sempit dan label terpotong ("Siap di..."). */}
        {/* Nama kolom beserta titik warna. */}
        <span className="inline-flex min-w-0 items-center gap-2 text-sm font-semibold leading-tight">
          {/* Titik warna status. */}
          <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${config.dot}`} />
          {/* Nama status (Indonesia). */}
          <span>{applicationStatusLabel(status)}</span>
        </span>
        {/* Lencana jumlah lamaran di kolom. */}
        <span className="rounded-full bg-black/[6%] px-2 py-0.5 text-xs font-semibold tabular-nums">{apps.length}</span>
      </div>
      {/* Daftar kartu di kolom. */}
      <div data-testid={`board-column-list-${status}`} className={BOARD_LIST_CLASS}>
        {children}
      </div>
    </div>
  );
}

// AppListRow : satu baris tampilan daftar (juga dipakai di layar sempit sebagai pengganti papan).
function AppListRow({ app, gaps, fillYourself, needsCheck, duplicate, profileSkills, onOpen }: { app: AIApplicationData; gaps?: FormGaps; fillYourself?: boolean; needsCheck?: boolean; duplicate?: DuplicateInfo; profileSkills: readonly string[] | null; onOpen: () => void }) {
  // config: warna status; bila status tak dikenal pakai draft (`??` = nilai cadangan).
  const config = statusConfig[app.status] ?? statusConfig.draft;
  // job: data lowongan.
  const job = jobOf(app);
  // Kembalikan satu baris daftar.
  return (
    // Seluruh baris adalah satu tombol; onClick membuka jendela detail.
    // type: Bukan tombol kirim form.
    // onClick: Klik baris membuka jendela detail.
    // className: Kelas tampilan.
    <button
      type="button"
      onClick={onOpen}
      className="w-full min-h-11 rounded-xl border-2 border-[#999999] bg-white p-4 flex items-center gap-4 text-left hover:border-[#0A5BE0] transition"
    >
      {/* Kotak ikon. */}
      <div className="h-10 w-10 rounded-lg bg-[#0A5BE0]/10 grid place-items-center shrink-0" aria-hidden="true">
        {/* Ikon robot. */}
        <Bot className="h-5 w-5 text-[#0A5BE0]" />
      </div>
      {/* Kolom teks. */}
      <div className="flex-1 min-w-0">
        {/* Judul lowongan. */}
        <p className="text-sm font-semibold truncate">{jobDisplay(job).title}</p>
        {/* Baris perusahaan dan jumlah skill yang disorot. */}
        <p className="text-xs text-muted-foreground truncate">
          {/* Perusahaan dan jumlah skill yang disorot AI (disaring terhadap skill profil). */}
          {jobDisplay(job).company} · {highlightedSkills(app.tailored_skills, profileSkills).length} skill disorot AI
        </p>
        {/* Catatan duplikat. */}
        <DuplicateNote info={duplicate} className="truncate" />
        {/* Lencana status khusus layar sempit. */}
        <span className={`mt-1.5 inline-block px-2.5 py-0.5 rounded-full text-xs font-medium md:hidden ${config.color}`}>
          {/* Nama status dalam bahasa yang dibaca pengguna. */}
          {applicationStatusLabel(app.status)}
        </span>
        {/* Respons perusahaan, hanya bila ada. */}
        {app.company_response && (
          // Teks respons perusahaan.
          <p className="mt-1 text-xs text-[#3730A3] truncate">{app.company_response}</p>
        )}
        {/* Lencana "Perlu dilengkapi" untuk status ready dengan isian kosong. */}
        {app.status === "ready" && gaps && (
          <span className="mt-1.5 ml-1.5 inline-block align-top md:ml-0">
            <FormGapBadge gaps={gaps} />
          </span>
        )}
        {/* Lencana "Isi sendiri di situs". */}
        {fillYourself && (
          <span className="mt-1.5 ml-1.5 inline-block align-top md:ml-0">
            <FillYourselfBadge />
          </span>
        )}
        {/* Lencana "Perlu dicek". */}
        {needsCheck && (
          // Posisi lencana perlu dicek.
          <span className="mt-1.5 ml-1.5 inline-block align-top md:ml-0">
            {/* NeedsCheckBadge. */}
            <NeedsCheckBadge />
          </span>
        )}
      </div>
      {/* Kolom kanan (hanya layar lebar): status dan waktu. */}
      <div className="hidden md:flex items-center gap-4 text-xs">
        {/* Lencana status. */}
        <span className={`px-2.5 py-1 rounded-full font-medium ${config.color}`}>{applicationStatusLabel(app.status)}</span>
        {/* Keterangan waktu kirim. */}
        <span className="text-muted-foreground inline-flex items-center gap-1">
          {/* Ikon jam. */}
          <Clock className="h-3 w-3" aria-hidden="true" />
          {/* Teks waktu. */}
          {applicationSentNote(app)}
        </span>
      </div>
    </button>
  );
}

/**
 * AppsPage : komponen halaman /applications (diekspor agar bisa diimpor langsung).
 *
 * Tanpa props. Mengembalikan JSX: AppShell berisi judul dan ringkasan angka, pilihan tampilan, kotak cari dan saring,
 * papan atau daftar, panel antrean agen, dan dua dialog (penjelasan "Terkirim", dan detail lamaran).
 *
 * State utama (useState): applications (daftar), loading dan loadError, view ("kanban" atau "list"; di layar sempit
 * awalnya list), selectedApp (lamaran yang dibuka di jendela detail), searchQuery dan statusFilter, noteDraft (catatan
 * yang sedang diketik), approvalUi (keadaan tombol persetujuan), formGaps, attempts, agentFacts, logRowsByJob (hasil
 * percobaan agen), liveApprovals (persetujuan yang masih berlaku), profileSkills.
 *
 * Alur kerja:
 *   1. Saat dibuka, `loadApplications` membaca daftar lamaran dari Supabase.
 *   2. Efek lain membaca skill profil, log percobaan agen (`getApplyState`), dan persetujuan yang masih berlaku.
 *   3. Daftar dikelompokkan per status (`groupByStatus`, `groupForBoard`); kartu "Perlu dicek" ikut kolom "Perlu tindak lanjut".
 *   4. Pengguna dapat mencari, menyaring, menyeret kartu, atau membuka detail untuk mengajukan ke persetujuan dan mencatat hasil.
 *
 * Efek samping : membaca dan menulis tabel `ai_applications`, memanggil backend (persetujuan), menampilkan toast.
 * Kalau diubah: mengganti `groupForBoard` menjadi `groupByStatus` untuk papan membuat kartu "Perlu dicek" muncul di kolom
 * "Siap dikirim" lagi; menghapus rollback di moveApplication membuat kartu tetap di kolom baru walau penyimpanan gagal.
 */
export function AppsPage() {
    // KELOMPOK STATE (useState): masing-masing pasangan [nilai, pengubah]. Memanggil pengubah menggambar ulang komponen.
  // applications: semua lamaran milik pengguna dari database.
  const [applications, setApplications] = useState<AIApplicationData[]>([]);
  // loading: true selama daftar dimuat.
  const [loading, setLoading] = useState(true);
  // loadError: pesan galat pemuatan (string kosong = tidak ada).
  const [loadError, setLoadError] = useState("");
  // Di ponsel kolom Kanban tidak muat, jadi daftar jadi tampilan awal.
  const [view, setView] = useState<"kanban" | "list">(() =>
    // Di layar sempit (kurang dari 768 piksel) mulai dari tampilan daftar, selain itu papan.
    typeof window !== "undefined" && window.innerWidth < 768 ? "list" : "kanban",
  );
  // viewKey: naik tiap ganti tampilan agar animasi geser diputar ulang.
  const [viewKey, setViewKey] = useState(0);
  // direction: arah animasi geser.
  const [direction, setDirection] = useState<'next' | 'prev'>('next');
  // selectedApp: lamaran yang dibuka di jendela detail (null = tertutup).
  const [selectedApp, setSelectedApp] = useState<AIApplicationData | null>(null);
  // searchQuery: isi kotak cari lamaran.
  const [searchQuery, setSearchQuery] = useState("");
  // statusFilter: filter status ("all" = semua).
  const [statusFilter, setStatusFilter] = useState("all");
  // noteDraft: isi catatan yang sedang diketik.
  const [noteDraft, setNoteDraft] = useState("");
  // savingNote: true saat catatan sedang disimpan.
  const [savingNote, setSavingNote] = useState(false);
  // activeDragApp: lamaran yang sedang diseret (untuk DragOverlay).
  const [activeDragApp, setActiveDragApp] = useState<AIApplicationData | null>(null);
  // Id kartu yang dicoba dipindah ke "Terkirim": dialog menjelaskan bahwa status itu diisi Applify (lib/boardDnd.ts).
  const [pendingSubmitted, setPendingSubmitted] = useState<string | null>(null);
  // approvalUi: keadaan tombol persetujuan di jendela detail (idle, checking, none, pending, unknown).
  const [approvalUi, setApprovalUi] = useState<ApprovalUi>({ state: "idle" });
  // approvalBusy: true selama pengajuan berjalan.
  const [approvalBusy, setApprovalBusy] = useState(false);
  // Galat pengajuan tampil di dalam jendela, tepat di atas tombolnya, dan juga lewat toast.
  const [approvalError, setApprovalError] = useState("");
  // Isian wajib yang masih kosong saat agen berhenti, per job_id. Hanya untuk lamaran berstatus ready.
  const [formGaps, setFormGaps] = useState<Record<string, FormGaps>>({});
  // Percobaan agen terbaru per job_id, apa pun hasilnya: dasar lencana "Isi sendiri di situs"
  // dan teks di jendela detail. Naik satu setiap kali tugas apply selesai, supaya log baru dibaca lagi.
  const [attempts, setAttempts] = useState<Record<string, ApplyAttempt>>({});
  // Fakta percobaan agen terbaru per job_id (hasil kirim, isian yang diisi, jalur tangkapan layar) untuk blok
  // "Bukti dari agen" di jendela detail. Dibaca dari log yang sama dengan `attempts`.
  const [agentFacts, setAgentFacts] = useState<Record<string, AgentLogFacts>>({});
  // Baris log mentah per lowongan: dipakai memisahkan percobaan per lamaran (lib/applicationAttempts.ts), supaya kartu
  // tidak menampilkan bukti milik lamaran lain untuk lowongan yang sama.
  const [logRowsByJob, setLogRowsByJob] = useState<Record<string, unknown[]>>({});
  // applyReloads: penghitung yang naik tiap tugas apply selesai, memicu baca ulang log.
  const [applyReloads, setApplyReloads] = useState(0);
  // Persetujuan yang masih berlaku (disetujui, belum kedaluwarsa). null = belum dimuat atau gagal: tautan tidak disembunyikan.
  const [liveApprovals, setLiveApprovals] = useState<Set<string> | null>(null);
  // Skill profil untuk menyaring "Skill yang Disorot" saat ditampilkan: draf lama (dibuat sebelum penyaringan di
  // Edge Function) masih memuat skill lowongan yang tidak ada di profil (temuan 30, uji klik 21 November 2026).
  // null = belum dimuat atau gagal dimuat (hanya penyaring frasa yang berlaku); mode demo tidak memakainya.
  const [profileSkills, setProfileSkills] = useState<string[] | null>(null);
    // Efek: memuat skill profil sekali saat halaman dibuka (array dependensi [] = hanya sekali). Pola `(async () => { ... })()`
    // = fungsi async yang langsung dipanggil (efek tidak boleh async langsung). `alive` = penanda pembatalan; fungsi
    // pembersih (return) menurunkannya saat komponen ditutup agar jawaban yang terlambat tidak dipakai.
  useEffect(() => {
    // Mode demo tidak membaca database.
    if (isMockMode()) return;
    // alive: penanda masih terpasang; jadi false saat halaman ditutup sehingga jawaban terlambat tidak disimpan.
    let alive = true;
    // Fungsi async yang langsung dipanggil (IIFE), karena callback efek tidak boleh async.
    (async () => {
      // try: galat membaca profil ditangkap di catch di bawah.
      try {
        // Ambil pengguna yang login.
        const { data: { user } } = await supabase.auth.getUser();
        // Tanpa pengguna, tidak ada skill untuk dimuat.
        if (!user) return;
        // Baca skill dan pengalaman profil, ratakan jadi daftar teks.
        const skills = profileSkillList(await profileService.getSkillSource(user.id));
        // Simpan hanya bila halaman masih terpasang.
        if (alive) setProfileSkills(skills);
      // Galat tidak ditampilkan ke pengguna, hanya dicatat; halaman tetap jalan tanpa saringan skill.
      } catch (err) {
        console.warn("Skill profil belum bisa dimuat untuk menyaring Skill yang Disorot:", err);
      }
    // Panggil segera fungsi asinkron yang baru dibuat.
    })();
    // Fungsi pembersih: dipanggil React saat halaman ditutup.
    return () => {
      // Turunkan penanda supaya jawaban terlambat dibuang.
      alive = false;
    };
  // Dependensi [] kosong = jalan SEKALI saat halaman dibuka, mirip query di method controller index(). Kalau diubah: menghapus array membuatnya jalan sesudah setiap render, sehingga profil dibaca terus-menerus.
  }, []);

    // Efek: setiap kali lamaran yang dibuka (selectedId) atau statusnya berubah, cek apakah draf itu sudah menunggu
    // persetujuan. Hasilnya menentukan isi tombol di jendela detail ("Ajukan..." atau "Buka Persetujuan").
  // Draf yang belum dikirim: periksa apakah sudah menunggu persetujuan, supaya tidak diajukan dua kali.
  const selectedId = selectedApp?.id;
  // selectedStatus: status lamaran yang dibuka.
  const selectedStatus = selectedApp?.status;
  // Dijalankan ulang saat lamaran yang dibuka berganti: baca status persetujuannya.
  useEffect(() => {
    // Hapus galat pengajuan lama.
    setApprovalError("");
    // Bila tidak ada lamaran dibuka atau statusnya tidak bisa diajukan:
    if (!selectedId || !canRequestApproval(selectedStatus)) {
      // kembalikan tombol ke keadaan diam.
      setApprovalUi({ state: "idle" });
      // Selesai.
      return;
    }
    // alive: penanda untuk membuang jawaban terlambat.
    let alive = true;
    // Tandai sedang memeriksa.
    setApprovalUi({ state: "checking" });
    // Tanya backend adakah persetujuan menunggu untuk draf ini.
    getPendingApprovalFor(selectedId)
      // Bila ketemu:
      .then((pending) => {
        // Simpan keadaan "pending" dengan id persetujuan, atau "none" bila tidak ada.
        if (alive) setApprovalUi(pending ? { state: "pending", id: pending.id } : { state: "none" });
      })
      // Bila gagal:
      .catch((err) => {
        // Catat galat di console developer.
        console.error("Error checking pending approval:", err);
        // Keadaan "unknown": tombol tetap ada, pengajuan memeriksa lagi.
        if (alive) setApprovalUi({ state: "unknown" });
      });
    // Pembersih: dipanggil saat lamaran berganti atau halaman ditutup.
    return () => {
      // Turunkan penanda alive.
      alive = false;
    };
  // Dependensi [selectedId, selectedStatus]: periksa ulang tiap kali lamaran lain dibuka atau statusnya berubah. Kalau array dikosongkan, tombol persetujuan menampilkan keadaan lamaran yang pertama saja.
  }, [selectedId, selectedStatus]);

    // Efek: saat jendela detail dibuka, baca riwayat persetujuan (maksimal 100) dan simpan id yang masih berlaku. Gagal = null (tidak menyembunyikan tautan).
  // Persetujuan yang masih berlaku, dibaca saat jendela detail dibuka. Pertanyaan, kode, dan jalankan ulang hanya
  // ditawarkan untuk persetujuan yang masih berlaku; yang kedaluwarsa ada di Riwayat dan tidak bisa dijawab lagi
  // (audit Gemini 26 November 2026: kartu IDEKU mengarah ke Persetujuan padahal persetujuannya sudah kedaluwarsa).
  useEffect(() => {
    // Lewati bila tidak ada lamaran dibuka atau mode demo.
    if (!selectedId || isMockMode()) return;
    // alive: penanda untuk membuang jawaban terlambat.
    let alive = true;
    // Panggil backend lewat automationApi.
    automationApi
      // Baca riwayat persetujuan (maksimal 100).
      .getApprovalHistory({ limit: 100 })
      // Bila berhasil:
      .then((list) => {
        // Simpan id persetujuan yang masih berlaku.
        if (alive) setLiveApprovals(liveApprovalIds(list));
      })
      // Bila gagal:
      .catch(() => {
        // null = tidak diketahui.
        if (alive) setLiveApprovals(null);
      });
    // Pembersih efek.
    return () => {
      // Turunkan penanda alive.
      alive = false;
    };
  // Dependensi [selectedId]: baca ulang tiap membuka lamaran lain.
  }, [selectedId]);

    /**
     * handleRequestApproval : mengajukan satu draf ke antrean persetujuan.
     * Parameter : `app`. Langkah: (1) tandai sibuk dan kosongkan galat; (2) `requestApprovalForDraft` memanggil backend dengan
     * data lowongan dan surat; (3) status tombol menjadi "pending" dan toast sukses (draf baru, atau sudah ada di antrean);
     * (4) bila gagal, pesan galat tampil di jendela dan lewat toast; (5) `finally` selalu mematikan tanda sibuk.
     * Tidak mengirim lamaran sama sekali; lamaran baru jalan sesudah Setujui di /approvals.
     */
  const handleRequestApproval = async (app: AIApplicationData) => {
    // job: data lowongan lamaran ini.
    const job = jobOf(app);
    // Tandai pengajuan sedang berjalan.
    setApprovalBusy(true);
    // Hapus galat lama.
    setApprovalError("");
    // try: galat pengajuan ditangkap di catch di bawah.
    try {
      // Sama dengan tombol "Ajukan ke Persetujuan" di jendela Lamar dengan AI.
      const { approval, created } = await requestApprovalForDraft({
        // applicationId: id lamaran.
        applicationId: app.id,
        // jobId: id lowongan.
        jobId: app.job_id,
        // jobTitle: judul lowongan.
        jobTitle: job?.title,
        // company: perusahaan.
        company: job?.company,
        // platform: sumber lowongan.
        platform: job?.platform_source,
        // coverLetter: isi surat lamaran.
        coverLetter: app.cover_letter,
      });
      // Simpan keadaan pending dengan id persetujuan yang dibuat.
      setApprovalUi({ state: "pending", id: approval.id });
      // Toast sukses; teks berbeda bila persetujuan sudah ada sebelumnya.
      toast.success(created ? "Draf masuk antrean persetujuan. Setujui di halaman Persetujuan." : "Draf ini sudah ada di antrean persetujuan.");
    // Pengajuan persetujuan gagal.
    } catch (err) {
      // Catat galat di console developer.
      console.error("Error requesting approval:", err);
      // message: pesan ramah pengguna.
      const message = describeApprovalError(err, "Draf belum bisa diajukan.");
      // Tampilkan di jendela, tepat di atas tombol.
      setApprovalError(message);
      // Tampilkan juga lewat toast.
      toast.error(message);
    // Selesai, berhasil maupun gagal.
    } finally {
      // Matikan penanda sibuk apa pun hasilnya.
      setApprovalBusy(false);
    }
  };

    // viewOrder dipakai menentukan arah animasi saat pindah tampilan (papan ke daftar = geser ke kanan).
  const viewOrder: ("kanban" | "list")[] = ["kanban", "list"];
  // handleViewChange: dipanggil tombol papan atau daftar.
  const handleViewChange = (newView: "kanban" | "list") => {
    // currentIndex: posisi tampilan sekarang.
    const currentIndex = viewOrder.indexOf(view);
    // newIndex: posisi tampilan tujuan.
    const newIndex = viewOrder.indexOf(newView);
    // Arah animasi: maju bila tujuan lebih ke kanan.
    setDirection(newIndex > currentIndex ? 'next' : 'prev');
    // Ganti tampilan.
    setView(newView);
    // Naikkan viewKey agar animasi diputar ulang.
    setViewKey(k => k + 1);
  };

    // Sensor seret: mouse (mulai setelah bergeser 8 piksel), sentuhan (ditahan 250 ms dulu), dan keyboard. Detail ambang ada di lib/boardDnd.ts.
  // Mouse, sentuhan, dan keyboard (lib/boardDnd.ts). Bukan PointerSensor: seretan jari dibatalkan peramban saat halaman menggulir.
  // sensors: kumpulan sensor seret, mouse, sentuhan, dan keyboard.
  const sensors = useSensors(
    // Sensor mouse dengan syarat mulai dari konstanta papan.
    useSensor(MouseSensor, { activationConstraint: BOARD_MOUSE_CONSTRAINT }),
    // Sensor sentuhan dengan syarat tahan 250 ms.
    useSensor(TouchSensor, { activationConstraint: BOARD_TOUCH_CONSTRAINT }),
    // Sensor keyboard bawaan (aksesibilitas).
    useSensor(KeyboardSensor),
  );

    // loadApplications : memuat semua lamaran. `useCallback(..., [])` membuat fungsinya stabil. Di mode demo memakai data contoh.
    // Galat: daftar dikosongkan dan pesan ditampilkan dengan tombol Coba lagi. `finally` mematikan layar Memuat.
  const loadApplications = useCallback(async () => {
    // Nyalakan layar Memuat.
    setLoading(true);
    // Hapus galat lama.
    setLoadError("");
    // try: galat Supabase ditangkap di catch di bawah.
    try {
      // Mode demo:
      if (isMockMode()) {
        // pakai data lamaran contoh.
        setApplications(mockAIApplications as unknown as AIApplicationData[]);
        // selesai.
        return;
      }
      // Tanpa data contoh: akun nyata yang belum punya lamaran melihat state kosong, bukan lamaran palsu.
      // SQL: SELECT a.*, j.* FROM ai_applications a LEFT JOIN jobs j ON j.id = a.job_id WHERE a.user_id = :uid ORDER BY a.created_at DESC;
      // Eloquent: AiApplication::with('job')->where('user_id', auth()->id())->latest()->get(); (query-nya ada di src/services/aiApplicationService.ts)
      // Cara lain yang hasilnya sama: dua query terpisah (lamaran, lalu lowongan berdasarkan daftar id) digabung di JavaScript. Kalau diubah: tanpa saringan user_id, aturan RLS di database tetap hanya mengembalikan baris milik pengguna itu.
      setApplications(await aiApplicationService.getApplications());
    // Gagal memuat daftar lamaran.
    } catch (err) {
      // Rincian galat hanya untuk developer di console.
      console.error("Error loading applications:", err);
      // Kosongkan daftar.
      setApplications([]);
      // Simpan pesan galat ramah pengguna.
      setLoadError(describeError(err, "Daftar lamaran belum bisa dimuat."));
    // Hentikan status memuat.
    } finally {
      // Matikan layar Memuat apa pun hasilnya.
      setLoading(false);
    }
  // Dependensi [] pada useCallback: fungsi ini dibuat sekali dan identitasnya tetap, sehingga aman dipakai di dependensi useEffect.
  }, []);

    // Muat daftar sekali saat halaman dibuka (efek berjalan lagi hanya bila loadApplications berubah, yang tidak terjadi).
  useEffect(() => {
    // Muat lamaran sekali saat halaman dibuka.
    loadApplications();
  // Kalau diubah: menghapus array dependensi di sini membuat daftar dimuat ulang tanpa henti.
  }, [loadApplications]);

    // reloadAfterApply (di bawah): dipanggil QueuePanel saat tugas apply selesai. Memuat ulang daftar tanpa layar Memuat,
    // menjaga jendela detail yang terbuka (`find` mencari versi baru lamaran yang sama), dan menaikkan `applyReloads` supaya log dibaca lagi.
  // Tugas apply di antrean baru selesai: worker sudah mengubah lamaran dan menulis log percobaan, padahal daftar
  // ini dimuat sekali saat halaman dibuka. Muat ulang tanpa kerangka pemuatan; bila gagal, daftar yang ada
  // dipertahankan (galatnya hanya dicatat). Pembacaan log ikut diulang lewat applyReloads, dalam satu render
  // dengan daftar baru, jadi hanya ada satu kueri log.
  const reloadAfterApply = useCallback(async () => {
    // Mode demo: tidak ada yang dimuat ulang.
    if (isMockMode()) return;
    // try: galat diredam di catch (hanya peringatan).
    try {
      // Baca ulang semua lamaran dari database.
      const fresh = await aiApplicationService.getApplications();
      // Simpan daftar baru.
      setApplications(fresh);
      // Perbarui jendela detail yang terbuka dengan versi barunya (cari id yang sama).
      setSelectedApp((prev) => (prev ? fresh.find((a) => a.id === prev.id) ?? prev : prev));
      // Naikkan penghitung agar log percobaan agen dibaca ulang.
      setApplyReloads((n) => n + 1);
    // Pemuatan ulang diam-diam gagal: tidak mengganggu pengguna.
    } catch (err) {
      // Hanya peringatan di console; daftar lama dipertahankan.
      console.warn("Lamaran belum bisa dimuat ulang setelah tugas agen selesai:", err);
    }
  // Tanpa dependensi: fungsi yang sama dipakai di setiap render.
  }, []);

    // agentJobKey (di bawah): gabungan id lowongan unik yang diurutkan, dipakai sebagai kunci efek: `new Set` membuang duplikat,
    // `sort` membuat urutan stabil, `join(",")` menjadikannya satu teks agar perbandingan efek sederhana.
    // Efek sesudahnya memanggil `getApplyState` (log percobaan agen) setiap kunci atau `applyReloads` berubah, memakai pola `alive` yang sama.
  // Semua lamaran yang punya lowongan: ambil hasil percobaan agen dari log (kekurangan isian, apakah agen tidak
  // mengisi apa pun, dan bukti pengiriman untuk lamaran yang sudah terkirim). Tidak memblokir halaman; bila gagal,
  // lencana, daftar kekurangan, dan bukti tidak tampil dan halaman tetap berfungsi. Lencana dan daftar kekurangan
  // tetap hanya untuk draf dan ready (dijaga di tempat pemakaiannya). Kuncinya berubah juga saat kartu dipindah
  // antarkolom, jadi data ikut diperbarui.
  const agentJobKey = useMemo(
    // Kumpulkan job_id unik dari semua lamaran (Set), urutkan, gabung jadi satu teks "id1,id2".
    () => [...new Set(applications.filter((a) => a.job_id).map((a) => a.job_id))].sort().join(","),
    // Dependensi: hitung ulang hanya bila daftar lamaran berubah.
    [applications],
  );
  // Efek: baca log percobaan agen setiap kunci lowongan atau applyReloads berubah.
  useEffect(() => {
    // Bila tidak ada lowongan:
    if (!agentJobKey) {
      // kosongkan data kekurangan isian,
      setFormGaps({});
      // percobaan,
      setAttempts({});
      // fakta agen,
      setAgentFacts({});
      // dan baris log, lalu berhenti.
      setLogRowsByJob({});
      // Berhenti.
      return;
    }
    // alive: penanda untuk membuang jawaban terlambat.
    let alive = true;
    // Baca log percobaan untuk semua id lowongan (satu panggilan).
    getApplyState(agentJobKey.split(","))
      // Bila berhasil, ambil empat bagian hasilnya (attempts dan agentFacts diganti nama).
      .then(({ gaps, attempts: latest, agentFacts: facts, rowsByJob }) => {
        // Bila halaman sudah ditutup, buang.
        if (!alive) return;
        // Simpan kekurangan isian per lowongan.
        setFormGaps(gaps);
        // Simpan percobaan terbaru.
        setAttempts(latest);
        // Simpan fakta agen.
        setAgentFacts(facts);
        // Simpan baris log mentah.
        setLogRowsByJob(rowsByJob);
      })
      // Bila gagal:
      .catch((err) => {
        console.warn("Hasil percobaan agen belum bisa dimuat:", err);
        // Kosongkan semuanya bila halaman masih terpasang.
        if (alive) {
          // Kosongkan kekurangan isian.
          setFormGaps({});
          // Kosongkan percobaan.
          setAttempts({});
          // Kosongkan fakta agen.
          setAgentFacts({});
          // Kosongkan baris log.
          setLogRowsByJob({});
        }
      });
    // Pembersih efek.
    return () => {
      // Turunkan penanda alive.
      alive = false;
    };
  // Dependensi [agentJobKey, applyReloads]: baca ulang bila daftar lowongan yang ditampilkan berubah atau agen baru selesai bekerja (penghitung applyReloads naik).
  }, [agentJobKey, applyReloads]);

    // Turunan dari `attempts` (di-memoize) untuk panel antrean, lalu `perApplication` = percobaan dan fakta per LAMARAN (bukan
    // per lowongan). fillYourselfFor dan needsCheckFor menentukan lencana yang tampil.
  // Id tugas antrean -> isian yang terisi pada percobaan itu, untuk petunjuk tugas apply yang selesai tanpa
  // mengisi apa pun. Hanya percobaan terbaru per lowongan yang dikenal; tugas lama tidak diberi petunjuk khusus.
  // Dihitung dari aturan yang sama dengan lencana kartu (needsFillYourself): label antrean dan lencana tidak bisa berbeda.
  const fieldsFilledByQueue = useMemo(() => fieldsFilledByQueueJob(attempts), [attempts]);
  // sentByQueue: id tugas antrean yang sudah terkirim menurut percobaan.
  const sentByQueue = useMemo(() => sentQueueJobIds(attempts), [attempts]);
  // Lencana "Isi sendiri di situs" hanya untuk lamaran yang belum dikirim dan yang percobaan agennya sungguh ada
  // dan tidak mengisi apa pun (log status incomplete dengan 0 isian terisi atau reason no_fields_filled). Percobaan dicari per lowongan, jadi
  // yang tercatat sebelum lamaran ini dibuat tidak dihitung (attemptForApplication): draf baru yang belum pernah
  // diajukan atau diserahkan ke agen tidak mewarisi kegagalan draf lama untuk lowongan yang sama (temuan 33).
  // Untuk draf yang belum pernah dicoba agen, layar sengaja tidak menampilkan apa-apa, bukan petunjuk semacam
  // "Agen belum mendukung situs ini": tidak ada data di kode yang menyatakan sumber mana yang tidak bisa diisi agen
  // (hasilnya bergantung pada halaman, misalnya perlu masuk dulu), jadi petunjuk itu akan menjadi klaim tanpa bukti.
  // Percobaan dan fakta per lamaran: hanya log dalam jendela waktu lamaran itu (lib/applicationAttempts.ts). Percobaan
  // terbaru per lowongan (attempts, agentFacts) tetap dipakai Antrean Agen, yang memang per lowongan.
  const perApplication = useMemo(() => attemptsForApplications(applications, logRowsByJob), [applications, logRowsByJob]);
  // attemptOf: percobaan agen milik satu lamaran.
  const attemptOf = (app: AIApplicationData) => perApplication[app.id]?.attempt;
  // fillYourselfFor: true bila draf boleh diajukan dan percobaan agen tidak mengisi apa pun.
  const fillYourselfFor = (app: AIApplicationData) => canRequestApproval(app.status) && needsFillYourself(attemptOf(app));
  // "Perlu dicek": percobaan agen terbaru berhenti di tunggu kode keamanan (lib/needsCheck.ts). Status di database tetap
  // ready; kartunya hanya ditampilkan di kolom Perlu tindak lanjut dan hitungan terkirim tidak berubah.
  const needsCheckFor = (app: AIApplicationData) => isNeedsCheckApplication(app, perApplication[app.id]?.facts, !!attemptOf(app));

    // handleFollowUp : menandai bahwa pengguna sudah menindaklanjuti sendiri (tidak mengirim email). Di mode demo hanya mengubah state lokal;
    // selain itu memanggil `markFollowUpSent`, memperbarui jendela detail, lalu memuat ulang.
  // "Tandai: Sudah Kutindaklanjuti" hanya mencatat bahwa pengguna sendiri sudah follow-up. Applify tidak
  // mengirim email follow-up. Status `submitted` tetap di kolom Terkirim, dan kartu di `follow_up`
  // dikembalikan ke `submitted` agar tidak lagi masuk hitungan "Perlu tindak lanjut" (UX-P7-02).
  const handleFollowUp = async (appId: string) => {
    // markDone: salinan lamaran yang ditandai sudah follow-up (bila id cocok).
    const markDone = (a: AIApplicationData): AIApplicationData =>
      // Bila id cocok dengan lamaran yang ditandai:
      a.id === appId
        // salin dengan follow_up_sent true dan status baru,
        ? { ...a, follow_up_sent: true, status: nextStatusAfterFollowUpSent(a.status) as ApplicationStatus }
        // selain itu kembalikan lamaran tanpa perubahan.
        : a;
    // try: galat simpan ditangkap di catch di bawah.
    try {
      // Mode demo: ubah hanya di memori.
      if (isMockMode()) {
        // Terapkan markDone ke semua lamaran.
        setApplications(prev => prev.map(markDone));
        // Terapkan ke jendela detail.
        setSelectedApp(prev => (prev ? markDone(prev) : prev));
        // Selesai.
        return;
      }
      // Simpan ke database lewat aiApplicationService.
      await aiApplicationService.markFollowUpSent(appId);
      // Perbarui jendela detail.
      setSelectedApp(prev => (prev ? markDone(prev) : prev));
      // Toast sukses.
      toast.success("Tercatat: kamu sudah follow-up.");
      // Muat ulang daftar.
      loadApplications();
    // Gagal menandai follow-up.
    } catch (err) {
      // Catat galat di console developer.
      console.error("Error marking follow-up:", err);
      // Toast galat ramah pengguna.
      toast.error(describeError(err, "Catatan follow-up belum tersimpan. Coba lagi."));
    }
  };

    // moveApplication : memindah status satu lamaran dengan OPTIMISTIC UPDATE. Langkah: abaikan bila tidak ada atau status sama;
    // tolak (tampilkan dialog) bila tujuannya Terkirim; ubah di layar dulu; simpan lewat `updateStatus`; bila gagal kembalikan
    // `previousStatus` dan tampilkan toast galat. `useCallback(..., [applications])`: fungsi dibuat ulang bila daftar berubah.
  // Pindah status (seret kartu atau pilih dari daftar). Kartu dipindah dulu di layar; bila gagal tersimpan,
  // dikembalikan dan pengguna diberi tahu lewat toast.
  const moveApplication = useCallback((appId: string, targetStatus: ApplicationStatus) => {
    // current: lamaran yang dipindah.
    const current = applications.find(a => a.id === appId);
    // Tidak ada atau statusnya sudah sama: tidak melakukan apa pun.
    if (!current || current.status === targetStatus) return;
    // Bila tujuannya Terkirim (tidak boleh diisi manual):
    if (dropIntoSubmittedBlocked(current.status, targetStatus)) {
      // simpan id supaya dialog penjelasan tampil,
      setPendingSubmitted(appId);
      // lalu berhenti.
      return;
    }
    // previousStatus: status lama untuk dikembalikan bila gagal.
    const previousStatus = current.status;
    // Ubah status di layar lebih dulu (optimistic update).
    setApplications(prev => prev.map(a => a.id === appId ? { ...a, status: targetStatus } : a));
    // Ubah juga di jendela detail.
    setSelectedApp(prev => (prev && prev.id === appId ? { ...prev, status: targetStatus } : prev));
    // Mode demo: tidak ada penyimpanan.
    if (isMockMode()) return;
    // Simpan status baru ke database.
    aiApplicationService.updateStatus(appId, targetStatus).then(() => {  // SQL: UPDATE ai_applications SET status = :status, updated_at = now() WHERE id = :id; Eloquent: $app->update(['status' => $status]);
      // Toast sukses.
      toast.success(`Status diubah menjadi "${applicationStatusLabel(targetStatus)}".`);
    // Server menolak atau jaringan putus: perubahan di layar harus dibatalkan.
    }).catch((err) => {
      console.error("Gagal menyimpan status:", err);
      // Kembalikan status lama di daftar.
      setApplications(prev => prev.map(a => a.id === appId ? { ...a, status: previousStatus } : a));
      // Kembalikan status lama di jendela detail.
      setSelectedApp(prev => (prev && prev.id === appId ? { ...prev, status: previousStatus } : prev));
      // Toast galat dan beri tahu kartu dikembalikan.
      toast.error(describeError(err, "Status belum tersimpan, jadi kartu dikembalikan ke kolom semula. Coba lagi."));
    });
  // Dependensi [applications]: fungsi dibuat ulang saat daftar berubah supaya selalu membaca status terbaru. Kalau array dikosongkan, `current` dicari di daftar lama (kosong) dan pemindahan tidak bekerja.
  }, [applications]);

    // handleDragStart : mengingat kartu yang sedang diseret agar DragOverlay bisa menggambar bayangannya.
  const handleDragStart = useCallback((event: DragStartEvent) => {
    // app: lamaran yang sedang diseret, dicari dari id di event.
    const app = applications.find(a => a.id === event.active.id);
    // Simpan supaya DragOverlay bisa menggambar bayangannya.
    if (app) setActiveDragApp(app);
  // Dependensi [applications] supaya kartu dicari di daftar terbaru.
  }, [applications]);

    // handleDragEnd : kartu dilepas. `dragEndMove(event)` menerjemahkan hasil seretan menjadi { appId, status } atau null (dijatuhkan di luar kolom).
    // Dua kasus khusus ditolak: kartu "Perlu dicek" ke kolom Perlu tindak lanjut (status aslinya tidak boleh berubah) dan
    // kartu ke kolom Terkirim. Selain itu `moveApplication` dijalankan.
  const handleDragEnd = useCallback((event: DragEndEvent) => {
    // Seretan selesai: bayangan dihapus.
    setActiveDragApp(null);
    // move: hasil terjemahan seretan menjadi { appId, status }, atau null bila dilepas di luar kolom.
    const move = dragEndMove(event);
    // Dilepas di luar kolom: tidak ada perpindahan.
    if (!move) return;
    // dragged: lamaran yang diseret.
    const dragged = applications.find((a) => a.id === move.appId);
    // from: status asal kartu.
    const from = dragged?.status;
    // Kartu "Perlu dicek" sudah tampil di Perlu tindak lanjut: dijatuhkan di kolom itu tidak boleh mengubah status aslinya
    // menjadi follow_up (dihitung terkirim dan tidak bisa kembali ke submitted).
    if (dragged && move.status === NEEDS_CHECK_BOARD_COLUMN && needsCheckFor(dragged)) return;
    // "Terkirim" tidak bisa dipilih pengguna: hanya agen atau email yang mengisinya. Tampilkan penjelasan saja.
    if (dropIntoSubmittedBlocked(from, move.status)) {
      // Simpan id supaya dialog penjelasan tampil.
      setPendingSubmitted(move.appId);
      return;
    }
    // Pindahkan status (optimistic update, ada di moveApplication).
    moveApplication(move.appId, move.status);
    // needsCheckFor membaca attempts dan agentFacts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applications, moveApplication, perApplication]);

    // stats : ringkasan angka (total, terkirim, perlu tindak lanjut, sudah dibalas) untuk satu baris di bawah judul.
  // Hitungan yang sama dengan penghitung Beranda (lib/dashboardStats.ts): "Terkirim" mencakup semua lamaran yang sudah
  // dikirim (Terkirim, Perlu tindak lanjut, Sudah dibalas, dan Ditutup yang pernah dikirim), bukan hanya kolom Terkirim.
  const stats = summarizeApplications(applications);

    // filteredApps : daftar sesudah pencarian dan saringan status. Saringan "Siap dikirim" dan "Perlu tindak lanjut" mengikuti
    // kolom papan (supaya kartu "Perlu dicek" tersaring dengan benar), saringan lain lewat `filterApplications`.
  const filteredApps = useMemo(() => {
    // Saringan Siap dikirim dan Perlu tindak lanjut mengikuti kolom papan, jadi kartu "Perlu dicek" ikut Perlu tindak lanjut.
    const byBoardColumn = statusFilter === "ready" || statusFilter === NEEDS_CHECK_BOARD_COLUMN;
    // filterApplications menyaring daftar di browser menurut kata cari dan status. Setara ->where(...) di query Laravel, tetapi tanpa ke server.
    const rows = filterApplications(applications, { query: searchQuery, status: byBoardColumn ? "all" : statusFilter });
    // Bila bukan saringan kolom papan, hasil itu sudah cukup.
    if (!byBoardColumn) return rows;
    // Saringan kolom papan: ambil yang kolomnya sama. filter = menyisakan elemen yang syaratnya benar. Cara lain: perulangan for dengan push ke array baru.
    return rows.filter((a) => boardColumnOf(a.status, needsCheckFor(a)) === statusFilter);
    // needsCheckFor membaca attempts dan agentFacts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applications, searchQuery, statusFilter, perApplication]);
  // hasActiveFilter: true bila ada teks pencarian atau filter status selain "all".
  const hasActiveFilter = searchQuery.trim() !== "" || statusFilter !== "all";

    // Menyalin catatan lamaran yang dibuka ke kotak ketik setiap lamaran atau isi catatannya berubah.
  useEffect(() => {
    // Salin catatan lamaran yang dibuka ke kotak ketik (kosong bila belum ada).
    setNoteDraft(selectedApp?.company_response ?? "");
  // Dependensi: salin ulang isi catatan ke kotak saat lamaran lain dibuka atau catatannya berubah. Kalau array dikosongkan, kotak catatan masih memuat teks lamaran sebelumnya.
  }, [selectedApp?.id, selectedApp?.company_response]);

    // handleSaveCompanyResponse : menyimpan hasil dan catatan (mis. tag "Wawancara" + teks). Memanggil `updateCompanyResponse`,
    // memperbarui daftar dan jendela detail secara lokal, lalu toast. `finally` mematikan tanda menyimpan.
  const handleSaveCompanyResponse = async (rawValue: string) => {
    // Tanpa lamaran yang dibuka, tidak ada yang disimpan.
    if (!selectedApp) return;
    // Nyalakan penanda sedang menyimpan.
    setSavingNote(true);
    // try: galat simpan ditangkap di catch di bawah.
    try {
      // Simpan ke database; mengembalikan baris yang sudah diperbarui.
      const updated = await aiApplicationService.updateCompanyResponse(selectedApp.id, rawValue);
      // nextResponse: nilai dari server, atau teks yang diketik (dipangkas), atau undefined bila kosong.
      const nextResponse = updated?.company_response ?? (rawValue.trim() ? rawValue.trim() : undefined);
      // nextAt: waktu respons dari server, atau sekarang bila ada respons.
      const nextAt = updated?.response_received_at ?? (nextResponse ? new Date().toISOString() : undefined);
      // Perbarui lamaran itu di daftar (map membuat larik baru).
      setApplications((prev) =>
        // map menghasilkan daftar baru: hanya lamaran yang diedit diganti salinannya (`...a` menyalin semua field lain). Setara memperbarui satu model dalam collection.
        prev.map((a) => (a.id === selectedApp.id ? { ...a, company_response: nextResponse, response_received_at: nextAt } : a)),
      );
      // Perbarui juga jendela detail.
      setSelectedApp((prev) => (prev && prev.id === selectedApp.id ? { ...prev, company_response: nextResponse, response_received_at: nextAt } : prev));
      // Toast sukses; teks beda bila catatan dikosongkan.
      toast.success(nextResponse ? "Hasil dan catatan lamaran tersimpan." : "Catatan lamaran dibersihkan.");
    // Penyimpanan catatan gagal.
    } catch (err) {
      // Catat galat di console developer.  // galat dicatat, lalu pengguna diberi tahu lewat toast di bawah
      console.error("Gagal menyimpan catatan lamaran:", err);
      // Toast galat ramah pengguna.
      toast.error("Catatan lamaran belum tersimpan. Coba lagi.");
    // Tombol simpan aktif lagi.
    } finally {
      // Matikan penanda menyimpan apa pun hasilnya.
      setSavingNote(false);
    }
  };

    // Pengelompokan untuk papan dan daftar. groupedApps = per status apa adanya (angka sama dengan Beranda); displayedGroupedApps =
    // untuk kolom papan (kartu "Perlu dicek" pindah ke Perlu tindak lanjut; memakai hasil saringan bila ada saringan aktif);
    // duplicates = peta lamaran -> info lowongan ganda.
  // Same grouping function as the Dashboard counters (lib/dashboardStats.ts), so both screens show the same numbers.
  const groupedApps: Record<ApplicationStatus, AIApplicationData[]> = groupByStatus(applications);
  // Kolom papan: sama dengan groupedApps, kecuali kartu "Perlu dicek" yang ikut ke Perlu tindak lanjut.
  const displayedGroupedApps: Record<ApplicationStatus, AIApplicationData[]> = groupForBoard(
    // Bila ada filter aktif pakai hasil saringan, kalau tidak semua lamaran.
    hasActiveFilter ? filteredApps : applications,
    // Fungsi penentu apakah kartu Perlu dicek.
    needsCheckFor,
  );
  // Lowongan yang sama dengan lebih dari satu lamaran: kartunya diberi urutan dan waktu dibuat agar bisa dibedakan.
  const duplicates = useMemo(
    () => duplicateApplications(applications.map((a) => ({ id: a.id, created_at: a.created_at, job_id: a.job_id, title: jobOf(a)?.title, company: jobOf(a)?.company }))),
    // Dependensi: hitung ulang bila daftar lamaran berubah.
    [applications],
  );

    // Layar pemuatan awal.
  if (loading) {
    // Kembalikan layar memuat.
    return (
      // Kerangka halaman.
      <AppShell>
        {/* Wadah tengah layar; role status memberi tahu pembaca layar. */}
        <div className="flex items-center justify-center py-20" role="status" aria-live="polite">
          {/* Spinner berputar. */}
          <Loader2 className="h-8 w-8 animate-spin text-[#0A5BE0]" aria-hidden="true" />
          {/* Teks "Memuat lamaranmu...". */}
          <span className="ml-3 text-muted-foreground">Memuat lamaranmu...</span>
        </div>
      </AppShell>
    );
  }

    // NILAI TURUNAN UNTUK JENDELA DETAIL: dihitung tiap gambar ulang dari lamaran yang dipilih: lowongan, isian kosong, percobaan
    // agen terakhir, hasilnya (terkirim / masalah / pertanyaan / kode / kirim manual), apakah persetujuannya masih berlaku,
    // catatan percobaan lama, dan skill yang disorot. Semua keputusan teks dan tombol di jendela detail bersumber dari sini.
  const selectedJob = selectedApp ? jobOf(selectedApp) : undefined;
  // selectedGaps: isian wajib yang kosong (hanya untuk status ready).
  const selectedGaps = selectedApp && selectedApp.status === "ready" ? formGaps[selectedApp.job_id] : undefined;
  // selectedAttempt: percobaan agen untuk lamaran yang dibuka.
  const selectedAttempt = selectedApp ? attemptOf(selectedApp) : undefined;
  // selectedFillYourself: apakah perlu lencana "Isi sendiri di situs".
  const selectedFillYourself = selectedApp ? fillYourselfFor(selectedApp) : false;
  // selectedNeedsCheck: apakah lamaran ini berstatus Perlu dicek.
  const selectedNeedsCheck = selectedApp ? needsCheckFor(selectedApp) : false;
  // Hasil percobaan agen terbaru untuk lamaran ini (hanya percobaan sesudah lamaran dibuat, lihat attemptForApplication).
  const selectedFacts = selectedApp && selectedAttempt ? perApplication[selectedApp.id]?.facts : undefined;
  // selectedOutcome: label, petunjuk, dan nada hasil dari log agen (null bila tidak ada).
  const selectedOutcome = describeLogOutcome(selectedFacts);
  // Terkirim menurut log: agen menekan kirim dan halaman konfirmasi terdeteksi. Hanya ini yang disebut "Bukti pengiriman".
  const selectedSent = selectedOutcome?.tone === "sent";
  // Hasil lain (kirim belum terkonfirmasi, ditolak formulir, terisi sebagian) menggantikan teks "berhenti sebelum tombol kirim".
  const selectedIssue = selectedOutcome && !selectedSent ? selectedOutcome : null;
  // Pertanyaan wajib yang belum bisa dijawab agen (percobaan terbaru, belum terkirim). Dijawab di halaman Persetujuan.
  const selectedQuestionCount = questionsToAnswer(selectedFacts).length;
  // Agen menahan formulir karena situs lowongan mengirim kode keamanan ke email. Kodenya dimasukkan di halaman Persetujuan.
  const selectedAwaitingCode = awaitingCodeState(selectedFacts).waiting;
  // Agen berhenti sebelum kirim (situs belum diizinkan, dan sebagainya): pengguna bisa membuka formulir, menyalin isian,
  // atau menjalankan agen lagi. Pertanyaan, kode keamanan, dan hasil lain yang punya alur sendiri tidak masuk (lib/manualSubmit.ts).
  const selectedManualState = manualSubmitState(selectedFacts);
  // Persetujuan percobaan ini masih berlaku? Tidak diketahui (belum dimuat, gagal, atau log lama tanpa id) dianggap berlaku.
  const selectedApprovalId = selectedFacts?.approval_request_id ?? null;
  // approvalLive: true bila persetujuan tidak diketahui atau masih berlaku.
  const approvalLive = !selectedApprovalId || liveApprovals === null || liveApprovals.has(selectedApprovalId);
  // Log lama yang ditandai terkirim oleh pengguna sendiri: bukan kiriman agen, jadi tidak ada bukti dari situs untuk ditampilkan.
  const selectedManualSent = isManualSent(selectedFacts);
  // Lamaran terkirim lewat jalur lain (email, atau pengguna sendiri) atau persetujuannya sudah tidak berlaku, sedangkan
  // percobaan agen yang tercatat berhenti sebelum kirim: beri label percobaan lama dan tutup isiannya (kasus GoToGroup).
  const selectedStale = staleAttemptNote({
    // Apakah lamaran sudah terkirim.
    applicationSent: !!selectedApp && isApplicationSent(selectedApp),
    // Apakah persetujuan percobaan itu masih berlaku (null bila tidak diketahui).
    approvalLive: selectedApprovalId && liveApprovals !== null ? liveApprovals.has(selectedApprovalId) : null,
    // Fakta log percobaan.
    facts: selectedFacts,
  });
  // selectedSkills: skill yang disorot AI, disaring terhadap profil.
  const selectedSkills = selectedApp ? highlightedSkills(selectedApp.tailored_skills, profileSkills) : [];

    // STRUKTUR TAMPILAN (JSX di bawah):
    //   1. Judul "Lamaran Saya" dan satu baris ringkasan angka; tombol pilihan tampilan Papan atau Daftar.
    //   2. Bila ada galat memuat: ErrorState. Selain itu kotak cari dan saringan status, lalu salah satu dari: keadaan kosong,
    //      hasil saringan kosong, papan Kanban (kolom per status, DndContext, DragOverlay lewat portal), atau daftar.
    //   3. QueuePanel (antrean agen) di bawah papan.
    //   4. Dialog penjelasan "Terkirim tidak bisa dipilih manual".
    //   5. Dialog detail lamaran: status dan "Ubah status", blok Persetujuan (ajukan, atau tautan ke /approvals), hasil agen,
    //      bukti pengiriman, surat lamaran, skill yang disorot, catatan strategi AI, hasil dan catatan, dan tindak lanjut.
  // Gambar halaman.
  return (
    <AppShell>
      <header className="mb-6 flex items-center justify-between flex-wrap gap-3">
        {/* Kolom judul. */}
        <div>
          {/* Judul halaman. */}
          <h1 className="text-2xl md:text-3xl font-bold">Lamaran Saya</h1>
          {/* REQ-049: ringkasan angka cukup satu baris ini; empat kotak statistik yang mengulang angka yang sama dihapus. */}
          {/* Satu baris ringkasan angka. */}
          <p className="text-muted-foreground text-sm mt-1 tabular-nums">
            {/* Bila ada lamaran tampilkan ringkasan, kalau tidak pesan "Belum ada lamaran". */}
            {stats.total > 0 ? (
              // Fragmen: pembungkus tanpa elemen HTML tambahan.
              <>
                {/* Jumlah lamaran dan jumlah terkirim (dengan tooltip bila ada yang sudah pindah kolom). */}
                {stats.total} lamaran · <span title={stats.sent > groupedApps.submitted.length ? `${groupedApps.submitted.length} di kolom Terkirim, sisanya sudah pindah ke kolom berikutnya` : undefined}>{stats.sent} terkirim</span>
                {/* Jumlah yang perlu tindak lanjut (bila ada) dan jumlah yang sudah dibalas. */}
                {stats.followUp > 0 && <> · {stats.followUp} perlu tindak lanjut</>} · {stats.responded} sudah dibalas
              </>
            // Bila belum ada lamaran, tampil ajakan.
            ) : "Belum ada lamaran. Mulai dari halaman Lowongan."}
          </p>
        </div>
        {/* Tombol pilihan tampilan Papan atau Daftar. */}
        <div className="flex gap-2" role="group" aria-label="Pilih tampilan">
          {/* Tombol Papan: onClick memanggil handleViewChange("kanban"); disembunyikan di layar sempit; aria-pressed menandai aktif. */}
          {/* type: Bukan tombol kirim. */}
          {/* onClick: Klik pindah ke tampilan papan (kanban). */}
          {/* aria-pressed: Menandai tombol yang sedang aktif. */}
          {/* className: Disembunyikan di layar ponsel (md ke atas saja). */}
          <button
            type="button"
            onClick={() => handleViewChange("kanban")}
            aria-pressed={view === "kanban"}
            className={`hidden md:inline-flex min-h-11 px-3 rounded-lg items-center gap-2 text-sm border-2 transition ${
              // Bila papan aktif:
              view === "kanban"
                // gaya biru.
                ? "bg-[#0A5BE0] text-white border-[#0A5BE0]"
                // Bila tidak: gaya garis.
                : "border-[#999999] text-muted-foreground hover:text-foreground"
            // Akhir template string.
            }`}
          >
            {/* Ikon papan dan tulisan. */}
            <LayoutGrid className="h-4 w-4" aria-hidden="true" /> Papan
          </button>
          {/* Tombol Daftar: onClick memanggil handleViewChange("list"); aria-pressed menandai aktif. */}
          {/* type: Bukan tombol kirim. */}
          {/* onClick: Klik pindah ke tampilan daftar. */}
          {/* aria-pressed: Penanda aktif. */}
          {/* className: Kelas tampilan. */}
          <button
            type="button"
            onClick={() => handleViewChange("list")}
            aria-pressed={view === "list"}
            className={`min-h-11 px-3 rounded-lg inline-flex items-center gap-2 text-sm border-2 transition ${
              // Bila daftar aktif:
              view === "list"
                // gaya biru.
                ? "bg-[#0A5BE0] text-white border-[#0A5BE0]"
                // Bila tidak: gaya garis.
                : "border-[#999999] text-muted-foreground hover:text-foreground"
            // Akhir template string.
            }`}
          >
            {/* Ikon daftar dan tulisan. */}
            <List className="h-4 w-4" aria-hidden="true" /> Daftar
          </button>
        </div>
      </header>

      {/* Bila ada galat muat tampilkan ErrorState, kalau tidak isi halaman. */}
      {loadError ? (
        // ErrorState: pesan galat; onRetry memuat ulang.
        <ErrorState title="Daftar lamaran belum bisa dimuat" message={loadError} onRetry={loadApplications} />
      // Bila tidak ada galat muat, tampilkan isi halaman.
      ) : (
        // Fragmen: pembungkus tanpa elemen HTML tambahan.
        <>
          {/* Cari & Saring Lamaran (UX-P7-06) */}
          {applications.length > 0 && (
            // Baris kotak cari dan filter status.
            <div className="mb-4 flex flex-col sm:flex-row gap-2.5">
              {/* Wadah kotak cari. */}
              <div className="relative flex-1">
                {/* Ikon kaca pembesar. */}
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                {/* Kotak cari terkontrol: value dari searchQuery, onChange memperbarui state di setiap ketikan. */}
                {/* type: Kotak cari bawaan browser. */}
                {/* aria-label: Nama kotak untuk pembaca layar. */}
                {/* value: Isi mengikuti state searchQuery. */}
                {/* onChange: Tiap ketikan disimpan ke state; daftar langsung tersaring tanpa tombol kirim. Setara form GET ?q= di Laravel tetapi tanpa muat ulang. */}
                {/* placeholder: Teks contoh. */}
                {/* className: Kelas tampilan. */}
                <input
                  type="search"
                  aria-label="Cari lamaran"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari posisi, perusahaan, atau catatan..."
                  className="min-h-11 w-full rounded-xl border-2 border-[#999999] bg-white pl-9 pr-3 text-sm focus:border-[#0A5BE0] focus:outline-none"
                />
              </div>
              {/* Dropdown filter status terkontrol: value dari statusFilter. */}
              {/* aria-label: Menu pilihan status. */}
              {/* value: Nilai terpilih dari state. */}
              {/* onChange: Mengganti pilihan menyimpan ke state dan menyaring ulang. */}
              {/* className: Kelas tampilan. */}
              <select
                aria-label="Saring status lamaran"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="min-h-11 rounded-xl border-2 border-[#999999] bg-white px-3 text-sm focus:border-[#0A5BE0] focus:outline-none"
              >
                {/* Pilihan semua status beserta jumlahnya. */}
                <option value="all">Semua status ({applications.length})</option>
                {/* Pilihan aktif (selain Ditutup). */}
                <option value="active">Aktif (selain Ditutup)</option>
                {/* .map menggambar satu pilihan per status. */}
                {APPLICATION_STATUSES.map((s) => (
                  // Satu pilihan status.
                  <option key={s} value={s}>{applicationStatusLabel(s)}</option>
                ))}
              </select>
            </div>
          )}

          {/* Wadah isi; key=viewKey membuat animasi geser diputar ulang tiap ganti tampilan. */}
          <div key={viewKey} className={direction === 'next' ? 'animate-slide-right' : 'animate-slide-left'}>
            {/* Tiga keadaan: belum ada lamaran, tidak ada yang cocok dengan filter, atau tampilan papan atau daftar. */}
            {applications.length === 0 ? (
              // Layar kosong bila belum ada lamaran.
              <div className="text-center py-16 rounded-2xl border-2 border-dashed border-black/[10%]">
                {/* Ikon robot. */}
                <Bot className="h-12 w-12 mx-auto text-[#999999] mb-4" aria-hidden="true" />
                {/* Judul layar kosong. */}
                <h2 className="text-lg font-semibold mb-2">Belum ada lamaran</h2>
                {/* Penjelasan layar kosong. */}
                <p className="text-sm text-muted-foreground mb-6 max-w-md mx-auto">
                  {/* Penjelasan cara membuat lamaran pertama. */}
                  Pilih lowongan di halaman Lowongan, lalu tekan "Lamar dengan AI". Draf surat lamaran yang dibuat AI
                  akan tersimpan dan muncul di sini.
                </p>
                {/* Tautan ke halaman Lowongan. */}
                <Link to="/jobs" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0A5BE0] px-6 text-sm font-semibold text-white hover:bg-[#0256d3] transition">
                  {/* Ikon kaca pembesar. */}
                  {/* Ikon cari pada tautan menuju halaman Lowongan. */}
                  <Search className="h-4 w-4" aria-hidden="true" /> Cari lowongan
                </Link>
              </div>
            // Ada lamaran tetapi tidak ada yang cocok saringan:
            ) : filteredApps.length === 0 && hasActiveFilter ? (
              // Layar bila filter tidak menemukan apa pun.
              <div className="text-center py-12 rounded-2xl border-2 border-dashed border-black/[10%] bg-white/60">
                {/* Pesan tidak ada yang cocok. */}
                <p className="text-sm font-semibold">Tidak ada lamaran yang cocok dengan pencarian atau filter ini.</p>
                {/* Tombol mengosongkan pencarian dan filter (onClick). */}
                {/* type: Bukan tombol kirim. */}
                {/* onClick: Klik mengosongkan kata cari dan mengembalikan saringan status ke semua. */}
                {/* className: Kelas tampilan. */}
                <button
                  type="button"
                  onClick={() => { setSearchQuery(""); setStatusFilter("all"); }}
                  className="mt-3 inline-flex min-h-11 items-center rounded-xl border-2 border-[#0A5BE0]/40 px-4 text-sm font-semibold text-[#0A5BE0] hover:bg-[#0A5BE0]/5"
                >
                  {/* Teks tombol. */}
                  Tampilkan semua lamaran
                </button>
              </div>
            // Ada data dan pengguna memilih tampilan papan.
            ) : view === "kanban" ? (
              // Fragmen: papan Kanban dan daftar layar sempit.
              <>
                {/* DndContext: pembungkus seret dan lepas; props memasang sensor, deteksi tabrakan, dan penangan mulai dan selesai seret. */}
                {/* collisionDetection: Aturan menentukan kolom mana yang sedang ditimpa kartu. */}
                {/* onDragStart: Dipanggil saat kartu mulai diseret. */}
                {/* onDragEnd: Dipanggil saat kartu dilepas; di sinilah status diubah dan disimpan. */}
                {/* onDragCancel: Seretan dibatalkan: hilangkan bayangan kartu. */}
                {/* accessibility: Pengaturan pembaca layar. */}
                <DndContext
                  sensors={sensors}
                  collisionDetection={boardCollisionDetection}
                  onDragStart={handleDragStart}
                  onDragEnd={handleDragEnd}
                  onDragCancel={() => setActiveDragApp(null)}
                  accessibility={{
                    // Petunjuk cara menyeret dengan papan ketik.
                    screenReaderInstructions: { draggable: BOARD_SCREEN_READER_INSTRUCTIONS },
                    // Kalimat yang dibacakan selama seretan; butuh judul kartu.
                    announcements: boardAnnouncements((id) => {
                      // find = cari elemen pertama yang id-nya cocok.
                      const card = applications.find((a) => a.id === id);
                      // Kembalikan judul lowongan kartu itu.
                      return jobDisplay(card ? jobOf(card) : undefined).title;
                    }),
                  }}
                >
                  {/* Papan: kolom hanya di layar lebar (md ke atas). */}
                  <div className="hidden md:grid grid-cols-3 xl:grid-cols-6 gap-3">
                    {/* .map menggambar satu kolom per status. */}
                    {APPLICATION_STATUSES.map((status) => (
                      // DroppableColumn: kolom tempat kartu bisa dijatuhkan.
                      <DroppableColumn key={status} status={status} apps={displayedGroupedApps[status]}>
                        {/* .map menggambar satu kartu per lamaran di kolom. */}
                        {displayedGroupedApps[status].map((app) => (
                          // DraggableKanbanCard: kartu yang bisa diseret; onOpen membuka jendela detail.
                          <DraggableKanbanCard key={app.id} app={app} gaps={formGaps[app.job_id]} fillYourself={fillYourselfFor(app)} needsCheck={needsCheckFor(app)} duplicate={duplicates.get(app.id)} onOpen={() => setSelectedApp(app)} />
                        ))}
                      </DroppableColumn>
                    ))}
                  </div>
                  {/* Portal ke body: di dalam wadah beranimasi (transform) `position: fixed` bergeser dari penunjuk. */}
                  {typeof document !== "undefined" && createPortal(
                    <DragOverlay>
                      {/* Bila ada kartu yang diseret, gambar ringkasannya; kalau tidak kosong. */}
                      {activeDragApp ? (
                        // Kotak kartu bayangan.
                        <div className="rounded-xl bg-white border-2 border-[#0A5BE0] p-3 shadow-lg rotate-2">
                          {/* Judul lowongan. */}
                          <p className="text-sm font-semibold">{jobDisplay(jobOf(activeDragApp)).title}</p>
                          {/* Perusahaan. */}
                          <p className="text-xs text-muted-foreground">{jobDisplay(jobOf(activeDragApp)).company}</p>
                        </div>
                      // Tidak ada kartu diseret: tidak menggambar apa pun.
                      ) : null}
                    </DragOverlay>,
                    // createPortal menggambar bayangan langsung di body agar tidak terpotong wadah.
                    document.body,
                  )}
                </DndContext>
                {/* Layar sempit: papan disembunyikan, jadi daftar ditampilkan sebagai gantinya */}
                {/* Daftar untuk layar sempit. */}
                <div className="md:hidden space-y-3">
                  {/* Satu baris daftar per lamaran hasil saringan. */}
                  {/* map menggambar satu baris per lamaran (tampilan daftar), setara @foreach. */}
                  {filteredApps.map((app) => <AppListRow key={app.id} app={app} gaps={formGaps[app.job_id]} fillYourself={fillYourselfFor(app)} needsCheck={needsCheckFor(app)} duplicate={duplicates.get(app.id)} profileSkills={profileSkills} onOpen={() => setSelectedApp(app)} />)}
                </div>
              </>
            // Cabang lain dari rantai kondisi di atas.
            ) : (
              // Tampilan daftar (bukan papan).
              <div className="space-y-3">
                {/* Satu baris daftar per lamaran hasil saringan. */}
                {filteredApps.map((app) => <AppListRow key={app.id} app={app} gaps={formGaps[app.job_id]} fillYourself={fillYourselfFor(app)} needsCheck={needsCheckFor(app)} duplicate={duplicates.get(app.id)} profileSkills={profileSkills} onOpen={() => setSelectedApp(app)} />)}
              </div>
            )}
          </div>
        </>
      )}

      {/* Antrean tugas agen: tempat memantau tombol "Isi Formulir Saja". Di bawah papan, bukan di atasnya: panel
          baru muncul beberapa detik setelah halaman terbuka dan tingginya berubah-ubah (kosong, satu tugas, sepuluh
          tugas), jadi di atas papan ia menggeser papan sekitar 230 px ke bawah (temuan 31, uji klik 21 November 2026). */}
      <QueuePanel onApplyFinished={reloadAfterApply} fieldsFilledByQueue={fieldsFilledByQueue} sentByQueue={sentByQueue} />

      {/* Detail lamaran: dialog Radix (Esc menutup, fokus terkunci di dalam, dibaca pembaca layar sebagai dialog) */}
      {/* Dialog penjelasan "Terkirim tidak bisa dipilih manual"; terbuka bila pendingSubmitted terisi. */}
      <Dialog open={!!pendingSubmitted} onOpenChange={(open) => { if (!open) setPendingSubmitted(null); }}>
        {/* Isi dialog. */}
        <DialogContent className="max-w-md">
          {/* Kepala dialog. */}
          <DialogHeader>
            {/* Judul dialog. */}
            <DialogTitle>{SUBMITTED_BLOCKED_TEXT.title}</DialogTitle>
            {/* Deskripsi dialog. */}
            <DialogDescription>{SUBMITTED_BLOCKED_TEXT.description}</DialogDescription>
          </DialogHeader>
          {/* Kaki dialog berisi tombol OK. */}
          <DialogFooter className="gap-2 sm:gap-2">
            {/* Tombol OK: onClick menutup dialog. */}
            {/* type: Bukan tombol kirim. */}
            {/* onClick: Menutup dialog penjelasan. */}
            {/* className: Kelas tampilan. */}
            <button
              type="button"
              onClick={() => setPendingSubmitted(null)}
              className="min-h-11 rounded-xl bg-[#0A5BE0] px-5 text-sm font-semibold text-white hover:bg-[#0256d3] transition"
            >
              {/* Teks tombol. */}
              {SUBMITTED_BLOCKED_TEXT.ok}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog detail lamaran; terbuka bila selectedApp terisi; menutup dengan mengosongkannya. */}
      <Dialog open={!!selectedApp} onOpenChange={(open) => { if (!open) setSelectedApp(null); }}>
        {/* Isi dialog (bisa digulir bila panjang). */}
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          {/* Isi hanya bila ada lamaran yang dipilih. */}
          {selectedApp && (
            // Fragmen: pembungkus tanpa elemen HTML tambahan.
            <>
              {/* Kepala dialog. */}
              <DialogHeader>
                {/* Judul dialog: judul lowongan. */}
                <DialogTitle className="flex items-center gap-2 pr-6">
                  {/* Ikon robot. */}
                  <Bot className="h-5 w-5 text-[#0A5BE0]" aria-hidden="true" />
                  {/* Judul lowongan. */}
                  {jobDisplay(selectedJob).title}
                </DialogTitle>
                {/* Nama perusahaan. */}
                <DialogDescription>{jobDisplay(selectedJob).company}</DialogDescription>
              </DialogHeader>

              {/* Wadah isi detail. */}
              <div className="space-y-5">
                {/* Baris status. */}
                <div className="flex flex-wrap items-center gap-3">
                  {/* Lencana status lamaran. */}
                  <span className={`px-3 py-1.5 rounded-full text-sm font-medium ${(statusConfig[selectedApp.status] ?? statusConfig.draft).color}`}>
                    {/* Label status berbahasa Indonesia. */}
                    {applicationStatusLabel(selectedApp.status)}
                  </span>
                  {/* Lencana "Isi sendiri di situs", hanya bila berlaku. */}
                  {selectedFillYourself && <FillYourselfBadge />}
                  {/* Tanggal kirim, hanya bila sudah terkirim dan ada waktunya. */}
                  {isApplicationSent(selectedApp) && selectedApp.submitted_at && (
                    // Teks tanggal.
                    <span className="text-xs text-muted-foreground">
                      {/* Tanggal kirim diformat gaya Indonesia, setara ->format('d/m/Y') di Carbon. */}
                      Dikirim {new Date(selectedApp.submitted_at).toLocaleDateString("id-ID")}
                    </span>
                  )}
                  {/* Label untuk dropdown Ubah status. */}
                  <label className="ml-auto flex items-center gap-2 text-sm">
                    {/* Teks label. */}
                    <span className="text-muted-foreground">Ubah status</span>
                    {/* Dropdown status: onChange menolak "Terkirim" lewat dialog, selain itu memanggil moveApplication. */}
                    {/* value: Nilai menu = status lamaran sekarang. */}
                    {/* onChange: Dijalankan saat pengguna memilih status lain. */}
                    {/* className: Kelas tampilan. */}
                    <select
                      value={selectedApp.status}
                      onChange={(e) => {
                        // target: status yang dipilih.
                        const target = e.target.value as ApplicationStatus;
                        // Bila tujuannya Terkirim (tidak boleh manual):
                        if (dropIntoSubmittedBlocked(selectedApp.status, target)) {
                          // simpan id supaya dialog penjelasan tampil,
                          setPendingSubmitted(selectedApp.id);
                          // lalu berhenti.
                          return;
                        }
                        // Pindahkan status.
                        moveApplication(selectedApp.id, target);
                      }}
                      className="min-h-11 rounded-lg border-2 border-[#999999] bg-white px-3 text-base md:text-sm"
                    >
                      {/* .map menggambar satu pilihan per status. */}
                      {APPLICATION_STATUSES.map((s) => (
                        // Satu pilihan; dimatikan bila tidak boleh dipilih (Terkirim, atau follow_up untuk Perlu dicek).
                        <option key={s} value={s} disabled={dropIntoSubmittedBlocked(selectedApp.status, s) || (selectedNeedsCheck && s === NEEDS_CHECK_BOARD_COLUMN)}>
                          {/* Nama status pada pilihan. Pilihan yang tidak boleh dipilih manual dinonaktifkan lewat atribut disabled. */}
                          {applicationStatusLabel(s)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {/* Draf yang belum dikirim bisa diajukan dari sini, tanpa membuka lagi jendela Lamar dengan AI */}
                {canRequestApproval(selectedApp.status) && (
                  // Kotak Persetujuan.
                  <div className="rounded-xl border-2 border-[#16150F]/10 p-4 space-y-3">
                    {/* Judul bagian. */}
                    <h3 className="text-sm font-semibold flex items-center gap-1.5">
                      {/* Ikon perisai. */}
                      <ShieldCheck className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" />
                      {/* Judul bagian persetujuan: gerbang manusia sebelum agen mengirim. */}
                      Persetujuan
                    </h3>
                    {/* Bila sudah menunggu persetujuan tampilkan tautan; kalau tidak tampilkan hasil agen dan tombol ajukan. */}
                    {approvalUi.state === "pending" ? (
                      // Fragmen: pembungkus tanpa elemen HTML tambahan.
                      <>
                        {/* Penjelasan draf sudah menunggu persetujuan. */}
                        <p className="text-sm text-muted-foreground">
                          {/* Penjelasan: tanpa persetujuan agen tidak mengirim (inti human-in-the-loop). */}
                          Draf ini sudah menunggu persetujuanmu (berlaku {APPROVAL_VALID_TEXT}). Tanpa persetujuan, agen tidak akan mengirim.
                        </p>
                        {/* Tautan ke /approvals. */}
                        {/* to: Menuju halaman Persetujuan. */}
                        <Link
                          to="/approvals"
                          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#16150F] px-5 text-sm font-semibold text-white hover:-translate-y-0.5 hover:shadow-lg transition"
                        >
                          {/* Ikon perisai. */}
                          <ShieldCheck className="h-4 w-4 text-[#D2F801]" aria-hidden="true" />
                          Buka Persetujuan
                        </Link>
                      </>
                    // Belum ada persetujuan yang menunggu: tampilkan hasil agen dan tombol pengajuan.
                    ) : (
                      // Fragmen: pembungkus tanpa elemen HTML tambahan.
                      <>
                        {/* Hasil agen yang bermasalah, hanya bila ada. */}
                        {selectedIssue && (
                          // Kotak hasil; kuning bila kirim belum terkonfirmasi.
                          // data-testid: Penanda untuk tes.
                          // className: Warna kuning bila hasil belum terverifikasi, abu-abu selain itu.
                          <div
                            data-testid="agent-outcome"
                            className={`rounded-xl p-3 text-sm space-y-1 ${selectedIssue.tone === "unverified" ? "bg-[#FEF3C7] text-[#92400E]" : "bg-[#F5F5F5]"}`}
                          >
                            {/* Label hasil. */}
                            <p className="font-semibold">{selectedIssue.label}</p>
                            {/* Petunjuk hasil. */}
                            <p>{selectedIssue.hint}</p>
                          </div>
                        )}
                        {/* Tombol hasil akhir, untuk kirim belum terkonfirmasi atau Perlu dicek, hanya bila persetujuan masih berlaku. */}
                        {(selectedIssue?.tone === "unverified" || selectedNeedsCheck) && selectedApprovalId && approvalLive && (
                          // OutcomeActions: onChanged menutup jendela, memuat ulang lamaran, dan menaikkan penghitung log.
                          // approvalId: id persetujuan yang hasilnya mau ditandai.
                          // stage: Tahap menentukan tombol apa yang ditawarkan.
                          // approvalStatus: Status persetujuannya sudah disetujui.
                          // row: Baris log percobaan agen.
                          // jobUrl: Tautan lowongan asli.
                          // platform: Nama portal.
                          // className: Kelas tambahan.
                          // onChanged: Dipanggil sesudah pengguna menandai hasil, untuk memuat ulang data.
                          <OutcomeActions
                            approvalId={selectedApprovalId}
                            stage={selectedNeedsCheck ? "needs_action" : "unverified"}
                            approvalStatus="approved"
                            row={selectedFacts}
                            jobUrl={selectedJob?.external_url}
                            platform={selectedJob?.platform_source}
                            className="mt-0"
                            onChanged={async () => {
                              // Tutup jendela detail.
                              setSelectedApp(null);
                              // Tunggu daftar lamaran dimuat ulang.
                              await loadApplications();
                              // Naikkan penghitung supaya log agen dibaca ulang.
                              setApplyReloads((n) => n + 1);
                            }}
                          />
                        )}
                        {/* Catatan bila persetujuan sudah tidak berlaku dan ada tindakan yang seharusnya muncul. */}
                        {!approvalLive && (selectedIssue || selectedNeedsCheck || selectedQuestionCount > 0 || selectedAwaitingCode || !!selectedManualState) && (
                          // Kotak catatan.
                          <p data-testid="agent-stale-approval" className="rounded-xl bg-[#F5F5F5] p-3 text-sm">
                            {/* Peringatan bahwa persetujuan lama sudah tidak berlaku. */}
                            {STALE_APPROVAL_TEXT}
                          </p>
                        )}
                        {/* Panel Perlu dicek. */}
                        {selectedNeedsCheck && (
                          // Kotak panel.
                          <div data-testid="needs-check-panel" className="rounded-xl bg-[#FEF3C7] p-3 text-sm text-[#92400E] space-y-2">
                            {/* Judul panel. */}
                            <p id="detail-needs-check-heading" className="font-semibold">{NEEDS_CHECK_HEADING}</p>
                            {/* Kalimat penjelasan. */}
                            <p>{NEEDS_CHECK_INTRO}</p>
                            {/* Daftar langkah bernomor. */}
                            <ol aria-labelledby="detail-needs-check-heading" className="list-decimal space-y-0.5 break-words pl-5">
                              {/* .map menggambar satu langkah per butir. */}
                              {NEEDS_CHECK_STEPS.map((step, i) => <li key={i}>{step}</li>)}
                            </ol>
                            {/* Baris tombol. */}
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              {/* Tombol buka formulir, hanya bila alamat lowongan aman. */}
                              {safeJobUrl(selectedJob?.external_url) && (
                                // Tautan ke formulir lowongan di tab baru.
                                // href: Alamat formulir; safeJobUrl hanya meloloskan alamat web yang aman.
                                // target: Buka di tab baru; halaman tujuan tidak bisa mengendalikan tab asal (keamanan).
                                // className: Kelas tampilan.
                                <a
                                  href={safeJobUrl(selectedJob?.external_url) as string}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex min-h-11 items-center rounded-lg bg-[#0A5BE0] px-4 text-sm font-semibold text-white hover:bg-[#0256d3]"
                                >
                                  {/* Teks tautan buka formulir. */}
                                  {NEEDS_CHECK_OPEN_FORM_LABEL}
                                </a>
                              )}
                              {/* Tautan ke Persetujuan, hanya bila persetujuan masih berlaku. */}
                              {approvalLive && (
                                // Tautan ke /approvals.
                                // to: Menuju halaman Persetujuan.
                                // className: Kelas tampilan.
                                <Link
                                  to="/approvals"
                                  className="inline-flex min-h-11 items-center rounded-lg border-2 border-[#92400E]/40 bg-white px-4 text-sm font-semibold text-[#92400E] hover:bg-black/[4%]"
                                >
                                  {/* Teks tautan. */}
                                  {NEEDS_CHECK_APPROVALS_LABEL}
                                </Link>
                              )}
                            </div>
                          </div>
                        )}
                        {/* Pemberitahuan ada pertanyaan agen yang harus dijawab. */}
                        {selectedQuestionCount > 0 && approvalLive && (
                          // Kotak pemberitahuan.
                          <p data-testid="agent-questions-link" className="rounded-xl bg-[#FEF3C7] p-3 text-sm text-[#92400E]">
                            {/* Jumlah pertanyaan yang menunggu jawaban pengguna; agen tidak mengarang jawaban. */}
                            Agen butuh jawabanmu untuk {selectedQuestionCount} pertanyaan. Jawab di halaman{" "}
                            <Link to="/approvals" className="font-semibold underline underline-offset-4">Persetujuan</Link>.
                          </p>
                        )}
                        {/* Pemberitahuan agen menunggu kode keamanan. */}
                        {selectedAwaitingCode && approvalLive && (
                          <p data-testid="agent-code-link" className="rounded-xl bg-[#FEF3C7] p-3 text-sm text-[#92400E]">
                            {/* Isi pesan. */}
                            Agen menunggu kode keamanan dari emailmu. Masukkan di halaman{" "}
                            <Link to="/approvals" className="font-semibold underline underline-offset-4">Persetujuan</Link>.
                          </p>
                        )}
                        {/* Panel kirim manual, hanya bila berlaku. */}
                        {selectedManualState && (
                          // AgentManualSubmit: props memberi id persetujuan (bila berlaku), baris log, dan tautan lowongan.
                          // className: Kelas tambahan.
                          // approvalId: id persetujuan hanya dikirim bila masih berlaku.
                          // row: Data percobaan agen.
                          // jobUrl: Tautan lowongan.
                          // loadCoverLetter: Minta komponen memuat cover letter untuk disalin.
                          <AgentManualSubmit
                            className="mt-0"
                            approvalId={approvalLive ? selectedFacts?.approval_request_id : undefined}
                            row={selectedFacts}
                            jobUrl={selectedJob?.external_url}
                            loadCoverLetter
                          />
                        )}
                        {/* Teks keadaan draf; tampil hanya bila tidak ada hasil, kode, atau kirim manual. Isinya dipilih berantai menurut status dan percobaan agen. */}
                        {!selectedIssue && !selectedAwaitingCode && !selectedManualState && <p className="text-sm text-muted-foreground">
                          {/* Kalimat penjelas keadaan draf, dipilih bertingkat menurut fakta yang ada. */}
                          {selectedFillYourself
                            ? // Agen tidak mengisi satu isian pun: lamaran belum terkirim, jadi jangan menulis bahwa formulir sudah dibuka dan diisi.
                              // Teks baku saat tidak ada satu pun isian terisi.
                              NO_FIELDS_FILLED_TEXT
                            // Bila status siap dikirim:
                            : selectedApp.status === "ready"
                              ? (selectedAttempt?.fieldsFilled ?? 0) > 0
                                ? // Status ready ditulis worker sesudah mengisi sebagian atau seluruh formulir. Teks ini hanya untuk percobaan yang mengisi minimal satu isian (fields_filled > 0).
                                  // Ya: formulir terisi, tinggal dikirim pengguna.
                                  "Agen sudah mengisi formulir lowongan ini lalu berhenti sebelum tombol kirim, jadi lamaran belum terkirim dan tetap di kolom Siap dikirim. Penyebabnya bisa situs ini belum ada di daftar kirim otomatis, atau ada isian wajib yang kosong. Bila ada data yang kurang, lengkapi dulu lalu ajukan lagi supaya agen mengisi ulang."
                                : // Ready lewat Ubah status, atau percobaan agen tidak tercatat: tidak ada bukti agen mengisi formulir.
                                  // Tidak ada catatan pengisian: jangan mengaku formulir sudah diisi.
                                  "Draf ini ditandai siap dikirim, tetapi belum ada catatan bahwa agen berhasil mengisi formulirnya. Kirim sendiri di situs lowongan, atau ajukan lagi supaya agen mencoba mengisi formulir."
                              // Selain itu: draf belum diajukan.
                              : "Draf ini belum diajukan. Tinjau suratnya, lalu ajukan ke persetujuan. Agen tidak mengirim apa pun sebelum kamu menyetujuinya."}
                        </p>}
                        {/* Daftar isian wajib yang masih kosong, hanya bila ada. */}
                        {selectedGaps && (
                          // Kotak daftar.
                          <div className="rounded-xl bg-[#FEF3C7] p-3 text-sm text-[#92400E] space-y-2">
                            {/* Judul daftar. */}
                            <p id="detail-form-gaps-heading" className="font-semibold">Isian wajib yang masih kosong saat agen berhenti:</p>
                            {/* Daftar bernomor. */}
                            <ol aria-labelledby="detail-form-gaps-heading" className="list-decimal space-y-0.5 break-words pl-5">
                              {selectedGaps.remaining.map((label, i) => <li key={i}>{label}</li>)}
                            </ol>
                            {/* Catatan CV belum terlampir, hanya bila cvAttached bernilai false. */}
                            {selectedGaps.cvAttached === false && (
                              <p>
                                CV belum terlampir. Unggah CV di <Link to="/profile" className="font-semibold underline underline-offset-4">Profil Saya</Link>.
                              </p>
                            )}
                            {/* Petunjuk data pribadi, hanya bila ada. */}
                            {personalDataHint(selectedGaps.remaining) && (
                              // Paragraf petunjuk.
                              <p data-testid="personal-data-hint">
                                {/* Petunjuk data pribadi mana yang kurang. */}
                                {personalDataHint(selectedGaps.remaining)}{" "}
                                {/* Tautan ke Pengaturan Agen. */}
                                <Link to="/automation-settings" className="font-semibold underline underline-offset-4">{PERSONAL_DATA_LINK_LABEL}</Link>
                              </p>
                            )}
                            {/* Paragraf ajakan melengkapi data. */}
                            <p>
                              {/* Tautan ke profil. */}
                              Lengkapi datanya di <Link to="/profile" className="font-semibold underline underline-offset-4">Profil Saya</Link> atau{" "}
                              {/* Tautan ke Pengaturan Agen, lalu ajakan mengajukan lagi. */}
                              <Link to="/automation-settings" className="font-semibold underline underline-offset-4">Pengaturan Agen</Link>, lalu ajukan lagi.
                            </p>
                          </div>
                        )}
                        {/* Catatan antrean persetujuan belum bisa diperiksa. */}
                        {approvalUi.state === "unknown" && (
                          // Teks kecil kuning bernada peringatan.
                          <p className="text-xs text-[#92400E]">
                            {/* Pemeriksaan antrean gagal; pengguna tetap boleh mengajukan. */}
                            Antrean persetujuan belum bisa diperiksa. Pengajuan akan memeriksanya lagi dan memberi tahu bila gagal.
                          </p>
                        )}
                        {/* Galat pengajuan, hanya bila ada. */}
                        {approvalError && (
                          // Kotak galat; role alert diumumkan pembaca layar.
                          <div role="alert" id="detail-approval-error" className="rounded-xl border-2 border-red-200 bg-red-50 p-3 text-sm text-red-700">
                            {/* Pesan galat pengajuan. */}
                            {approvalError}
                          </div>
                        )}
                        {/* Tombol ajukan: onClick memanggil handleRequestApproval; mati selama sibuk atau memeriksa. */}
                        {/* type: Bukan tombol kirim form. */}
                        {/* onClick: Klik membuat permintaan persetujuan untuk draf ini (belum mengirim lamaran). */}
                        {/* disabled: Mati selagi memproses atau memeriksa, mencegah pengajuan ganda. */}
                        {/* aria-describedby: Menghubungkan tombol dengan pesan galat untuk pembaca layar. */}
                        {/* className: Kelas tampilan. */}
                        <button
                          type="button"
                          onClick={() => handleRequestApproval(selectedApp)}
                          disabled={approvalBusy || approvalUi.state === "checking"}
                          aria-describedby={approvalError ? "detail-approval-error" : undefined}
                          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#16150F] px-5 text-sm font-semibold text-white hover:-translate-y-0.5 hover:shadow-lg transition disabled:opacity-60 disabled:hover:translate-y-0"
                        >
                          {/* Ikon spinner saat sibuk, ikon perisai saat tidak. */}
                          {approvalBusy || approvalUi.state === "checking" ? (
                            // Spinner berputar.
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          // Bila tidak sedang memproses: ikon biasa.
                          ) : (
                            // Ikon perisai.
                            <ShieldCheck className="h-4 w-4 text-[#D2F801]" aria-hidden="true" />
                          )}
                          {/* Tulisan tombol menurut keadaan: memeriksa, mengajukan, coba lagi, atau ajukan. */}
                          {approvalUi.state === "checking" ? "Memeriksa antrean..." : approvalBusy ? "Mengajukan..." : approvalError ? "Coba ajukan lagi" : selectedApp.status === "ready" ? "Ajukan lagi ke Persetujuan" : "Ajukan ke Persetujuan"}
                        </button>
                      </>
                    )}
                  </div>
                )}

                {/* Bukti dari agen, hanya bila ada fakta dan terkirim atau ada bukti. */}
                {selectedFacts && (selectedSent || hasAgentEvidence(selectedFacts)) && (
                  // Kotak bukti.
                  <div data-testid="agent-proof" className="rounded-xl border-2 border-[#16150F]/10 p-4 space-y-2">
                    {/* Judul bagian. */}
                    <h3 className="text-sm font-semibold flex items-center gap-1.5">
                      {/* Ikon robot. */}
                      <Bot className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" />
                      {/* Judul menurut keadaan: manual, bukti pengiriman, percobaan lama, atau bukti dari agen. */}
                      {selectedManualSent ? "Ditandai terkirim manual" : selectedSent ? "Bukti pengiriman" : selectedStale ? selectedStale.label : "Bukti dari agen"}
                    </h3>
                    {/* Petunjuk hasil bila terkirim. */}
                    {selectedSent && selectedOutcome && <p className="text-sm text-muted-foreground">{selectedOutcome.hint}</p>}
                    {/* Percobaan lama: tampilkan petunjuk dan bukti terlipat; selain itu bukti langsung. */}
                    {selectedStale ? (
                      <>
                        {/* Petunjuk percobaan lama. */}
                        <p data-testid="agent-proof-stale" className="text-sm text-muted-foreground">{selectedStale.hint}</p>
                        {/* Catatan percobaan lama tertutup: isiannya tidak boleh terbaca sebagai bukti kirim oleh agen. */}
                        <details data-testid="agent-proof-stale-toggle" className="group rounded-lg border-2 border-[#16150F]/10 bg-white">
                          {/* Judul lipatan. */}
                          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-xs font-semibold">
                            {/* Tulisan tombol lipat. */}
                            {STALE_ATTEMPT_TOGGLE_LABEL}
                            {/* Panah, berputar saat terbuka. */}
                            <ChevronDown className="h-4 w-4 transition group-open:rotate-180" aria-hidden="true" />
                          </summary>
                          {/* Isi lipatan. */}
                          <div className="border-t-2 border-[#16150F]/10 px-3 pb-3">
                            {/* AgentEvidence menampilkan tangkapan layar dan isian yang terisi. */}
                            <AgentEvidence stale screenshots={selectedFacts.screenshots} filledFields={selectedFacts.filled_fields} loggedAt={selectedFacts.logged_at} />
                          </div>
                        </details>
                      </>
                    // Selain itu tampilkan bukti seperti biasa.
                    ) : (
                      // AgentEvidence untuk percobaan terbaru.
                      <AgentEvidence screenshots={selectedFacts.screenshots} filledFields={selectedFacts.filled_fields} loggedAt={selectedFacts.logged_at} />
                    )}
                  </div>
                )}

                {/* Bagian surat lamaran. */}
                <div>
                  {/* Judul bagian. */}
                  <h3 className="text-sm font-semibold mb-2 flex items-center gap-1.5">
                    {/* Ikon dokumen. */}
                    <FileText className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" />
                    {/* Judul bagian surat lamaran buatan AI. */}
                    Surat Lamaran dari AI
                  </h3>
                  {/* Kotak surat; whitespace-pre-wrap mempertahankan baris baru. */}
                  <div className="rounded-xl bg-[#F5F5F5] p-4 text-sm whitespace-pre-wrap leading-relaxed">
                    {/* Isi surat lamaran dari AI. */}
                    {selectedApp.cover_letter}
                  </div>
                </div>

                {/* Skill yang disorot, hanya bila ada. */}
                {selectedSkills.length > 0 && (
                  // Wadah bagian.
                  <div>
                    {/* Judul bagian. */}
                    <h3 className="text-sm font-semibold mb-2 flex items-center gap-1.5">
                      {/* Ikon petir. */}
                      <Zap className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" />
                      {/* Judul daftar skill yang ditonjolkan AI. */}
                      Skill yang Disorot
                    </h3>
                    {/* Daftar skill. */}
                    <ul className="flex flex-wrap gap-2">
                      {/* .map menggambar satu lencana per skill. */}
                      {selectedSkills.map((skill, i) => (
                        // Satu lencana skill.
                        <li key={i} className="text-xs bg-[#0A5BE0]/10 text-[#0A5BE0] px-2.5 py-1 rounded-full font-medium">
                          {/* Nama skill. Daftar ini sudah disaring agar hanya skill yang benar-benar ada di profil. */}
                          {skill}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Catatan strategi AI, hanya bila ada. */}
                {selectedApp.ai_notes && (
                  // Wadah bagian.
                  <div>
                    {/* Judul bagian. */}
                    <h3 className="text-sm font-semibold mb-2 flex items-center gap-1.5">
                      {/* Ikon robot. */}
                      <Bot className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" />
                      {/* Judul catatan strategi dari AI. */}
                      Catatan Strategi AI
                    </h3>
                    {/* Kotak catatan. */}
                    <div className="rounded-xl bg-[#F5F5F5] p-4 text-sm whitespace-pre-wrap">
                      {/* Isi catatan AI. */}
                      {selectedApp.ai_notes}
                    </div>
                  </div>
                )}

                {/* Kotak Hasil dan Catatan Lamaran. */}
                <div className="rounded-xl border-2 border-[#16150F]/10 p-4 space-y-3">
                  {/* Judul bagian. */}
                  <h3 className="text-sm font-semibold">Hasil & Catatan Lamaran</h3>
                  {/* Baris tombol hasil cepat. */}
                  <div className="flex flex-wrap gap-2">
                    {/* .map menggambar satu tombol per pilihan hasil (Wawancara, Tawaran, dan seterusnya). */}
                    {OUTCOME_PRESETS.map((preset: OutcomePreset) => {
                      // active: apakah tag di catatan sama dengan tombol ini.
                      const active = extractOutcomeTag(noteDraft) === preset;
                      // Kembalikan tombol.
                      return (
                        // Tombol hasil: onClick menerapkan tag ke catatan lalu langsung menyimpan; aria-pressed menandai aktif.
                        // key unik per tombol pilihan hasil.
                        // type: Bukan tombol kirim.
                        // disabled: Mati selagi menyimpan.
                        // onClick: Klik menyusun catatan baru berlabel hasil tersebut, lalu menyimpannya.
                        // aria-pressed: Menandai pilihan yang aktif.
                        // className: Kelas tampilan menurut aktif atau tidak.
                        <button
                          key={preset}
                          type="button"
                          disabled={savingNote}
                          onClick={() => {
                            // next: teks catatan dengan tag baru.
                            const next = applyOutcomePreset(noteDraft, preset);
                            // Perbarui kotak ketik.
                            setNoteDraft(next);
                            // Simpan ke database.
                            handleSaveCompanyResponse(next);
                          }}
                          aria-pressed={active}
                          className={`min-h-11 rounded-lg border-2 px-3 text-xs font-semibold transition ${
                            // Bila aktif:
                            active
                              // biru.
                              ? "border-[#0A5BE0] bg-[#0A5BE0] text-white"
                              // Bila tidak: putih bergaris.
                              : "border-[#999999] bg-white text-foreground hover:border-[#0A5BE0]"
                          // Akhir template string.
                          }`}
                        >
                          {/* Nama pilihan hasil. */}
                          {preset}
                        </button>
                      );
                    })}
                    {/* Tombol Bersihkan hasil, hanya bila sudah ada catatan. */}
                    {selectedApp.company_response && (
                      // Tombol Bersihkan: onClick mengosongkan kotak dan menyimpan.
                      // type: Bukan tombol kirim.
                      // disabled: Mati selagi menyimpan.
                      // onClick: Kosongkan kotak lalu simpan catatan kosong.
                      // className: Kelas tampilan.
                      <button
                        type="button"
                        disabled={savingNote}
                        onClick={() => { setNoteDraft(""); handleSaveCompanyResponse(""); }}
                        className="min-h-11 rounded-lg border-2 border-black/15 px-3 text-xs font-medium text-muted-foreground hover:text-foreground"
                      >
                        {/* Teks tombol. */}
                        Bersihkan hasil
                      </button>
                    )}
                  </div>
                  {/* Kotak catatan terkontrol (maksimal 1000 karakter): value dari noteDraft, onChange memperbarui state. */}
                  {/* rows: Dua baris. */}
                  {/* maxLength: Maksimal 1000 karakter. */}
                  {/* aria-label: Nama kotak untuk pembaca layar. */}
                  {/* value: Isi mengikuti state noteDraft. */}
                  {/* onChange: Simpan ketikan ke state; belum ke database sampai tombol Simpan ditekan. */}
                  {/* placeholder: Teks contoh. */}
                  {/* className: Kelas tampilan. */}
                  <textarea
                    rows={2}
                    maxLength={1000}
                    aria-label="Catatan pribadi atau balasan perusahaan"
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder="Catat jadwal wawancara, alasan penolakan, atau balasan HRD di sini..."
                    className="w-full rounded-xl border-2 border-[#999999] bg-white p-3 text-sm focus:border-[#0A5BE0] focus:outline-none"
                  />
                  {/* Baris penjelasan dan tombol simpan. */}
                  <div className="flex items-center justify-between gap-2">
                    {/* Keterangan waktu pembaruan. */}
                    <span className="text-xs text-muted-foreground">
                      {/* Tanggal pembaruan bila ada, kalau tidak teks penjelas. */}
                      {selectedApp.response_received_at
                        // Bila sudah pernah disimpan, tampilkan tanggalnya.
                        ? `Diperbarui ${new Date(selectedApp.response_received_at).toLocaleDateString("id-ID")}`
                        // Bila belum, keterangan umum.
                        : "Disimpan di lamaranmu sendiri."}
                    </span>
                    {/* Tombol simpan: mati saat menyimpan atau catatan tidak berubah; onClick menyimpan noteDraft. */}
                    {/* disabled: Mati bila sedang menyimpan atau isi tidak berubah dibanding yang tersimpan. */}
                    {/* onClick: Klik menyimpan catatan. */}
                    {/* className: Kelas tampilan. */}
                    <button
                      type="button"
                      disabled={savingNote || noteDraft.trim() === (selectedApp.company_response ?? "").trim()}
                      onClick={() => handleSaveCompanyResponse(noteDraft)}
                      className="min-h-11 rounded-xl bg-[#0A5BE0] px-4 text-sm font-semibold text-white hover:bg-[#0256d3] transition disabled:opacity-50"
                    >
                      {/* Teks tombol berganti selama menyimpan. */}
                      {savingNote ? "Menyimpan..." : "Simpan catatan"}
                    </button>
                  </div>
                </div>

                {/* Kotak saran tindak lanjut: tampil untuk status Terkirim atau Perlu tindak lanjut yang punya jadwal dan belum ditandai. */}
                {(selectedApp.status === "submitted" || selectedApp.status === "follow_up") &&
                  // hanya bila ada tanggal saran tindak lanjut,
                  selectedApp.follow_up_scheduled &&
                  // dan pengguna belum menandai sudah menindaklanjuti.
                  !selectedApp.follow_up_sent && (
                  // Kotak saran.
                  <div className="rounded-xl bg-[#FEF3C7] border-2 border-[#FEF3C7] p-4">
                    {/* Judul saran. */}
                    <div className="flex items-center gap-2 mb-2">
                      {/* Ikon seru. */}
                      <AlertCircle className="h-4 w-4 text-[#92400E]" aria-hidden="true" />
                      {/* Teks judul menurut status. */}
                      <span className="text-sm font-semibold text-[#92400E]">
                        {/* Judul berbeda bila sudah jatuh tempo. */}
                        {selectedApp.status === "follow_up" ? "Saatnya tindak lanjut" : "Saran tindak lanjut"}
                      </span>
                    </div>
                    {/* Paragraf saran tanggal. */}
                    <p className="text-xs text-[#92400E]">
                      {/* Kalimat saran. */}
                      Disarankan menghubungi perusahaan sekitar{" "}
                      {/* Tanggal lengkap dengan nama hari. */}
                      {new Date(selectedApp.follow_up_scheduled).toLocaleDateString("id-ID", {
                        // Pilihan format: hari, tanggal, bulan.
                        weekday: "long", day: "numeric", month: "long",
                      })}
                      {/* Penegasan jujur bahwa tidak ada pengingat otomatis. */}
                      . Applify belum mengirim pengingat ke akunmu, jadi catat tanggal ini sendiri. Pesan tindak lanjut
                      kamu kirim sendiri; Applify tidak mengirim email tindak lanjut.
                    </p>
                    {/* Tombol penanda sudah follow-up: onClick memanggil handleFollowUp; hanya mencatat, tidak mengirim email. */}
                    {/* type: Bukan tombol kirim. */}
                    {/* onClick: Klik hanya mencatat bahwa pengguna sudah menghubungi perusahaan. */}
                    {/* title: Keterangan saat disorot. */}
                    {/* className: Kelas tampilan. */}
                    <button
                      type="button"
                      onClick={() => handleFollowUp(selectedApp.id)}
                      title="Hanya mencatat bahwa kamu sudah menghubungi perusahaan. Tidak ada email yang dikirim."
                      className="mt-3 min-h-11 px-4 rounded-lg bg-[#92400E] text-white text-sm font-semibold hover:opacity-90 transition inline-flex items-center gap-1.5"
                    >
                      {/* Ikon surat. */}
                      <Mail className="h-4 w-4" aria-hidden="true" />
                      {/* Ikon surat dan teks tombol. */}
                      Tandai: Sudah Kutindaklanjuti
                    </button>
                  </div>
                )}
                {/* Lencana sudah ditindaklanjuti, hanya bila berlaku. */}
                {showFollowUpDoneBadge(selectedApp) && (
                  // Kotak lencana hijau.
                  <div className="rounded-xl bg-green-50 border-2 border-green-200 p-4 flex items-center gap-2 text-sm font-medium text-green-800">
                    {/* Ikon centang. */}
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {/* Teks lencana. */}
                    {FOLLOW_UP_DONE_LABEL}
                  </div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}

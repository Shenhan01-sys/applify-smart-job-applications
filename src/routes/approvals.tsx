/**
 * src/routes/approvals.tsx : halaman PERSETUJUAN LAMARAN (URL: /approvals). Inilah titik "human-in-the-loop" Applify:
 * draf lamaran yang disiapkan AI baru boleh dikerjakan agen (worker Playwright di server atau ekstensi browser) setelah
 * pengguna memeriksa dan menekan Setujui di sini. Sesudah disetujui, halaman yang sama juga memantau apa yang
 * dilakukan agen: menunggu, bekerja, butuh jawaban, butuh kode keamanan, sudah terkirim, atau gagal.
 *
 * ROUTING BERBASIS FILE
 * Nama file `approvals.tsx` di folder src/routes otomatis menjadi URL `/approvals` (daftar rute dibuat generator ke
 * src/routeTree.gen.ts; mirip routes/web.php di Laravel tetapi tanpa ditulis tangan). `createFileRoute("/approvals")`
 * memberi opsi: `beforeLoad` (seperti middleware `auth`: bila tidak ada sesi login, alihkan ke /login), `head` (judul
 * tab browser), `validateSearch` (menyaring query string `?periksa=<id>`), dan `component` (fungsi penggambar halaman).
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil dari (menaut ke /approvals): menu aplikasi (src/lib/navItems.ts dipakai src/components/app/AppShell.tsx), tombol
 * "Periksa sekarang" di src/components/AIApplyModal.tsx (membuka /approvals?periksa=<id persetujuan>),
 * src/components/AutomationStatusCard.tsx, src/lib/inAppNotifications.ts, src/routes/settings.tsx, dan src/routes/payment.success.tsx.
 * Memanggil:
 *   - src/services/automationApi.ts : `getPendingApprovals` dan `getApprovalHistory` (backend Fastify: GET /api/approvals/pending
 *     dan riwayatnya; backend yang membaca tabel `approval_requests`).
 *   - src/services/emailApplyService.ts : `loadEmailApplyData` membaca data pelengkap kartu (status agen dari antrean,
 *     Gmail, alamat lowongan, dst.) langsung dari Supabase.
 *   - src/components/ApprovalReviewModal.tsx : layar Periksa (surat, jawaban formulir, Setujui, Tolak).
 *   - Komponen kartu status: AgentApplyStatus, AgentQuestions, AgentSecurityCode, AgentRunCard, AgentManualSubmit,
 *     LockedClaimBanner, OutcomeActions, EmailApplyPanel (semuanya di src/components).
 *   - Logika murni di src/lib: approvalTabs.ts (menempatkan kartu ke tab Menunggu atau Riwayat), approvalsRefresh.ts
 *     (aturan polling), approvalExpiry.ts, approvalsEmpty.ts, reviewDeepLink.ts, outcomeLocal.ts, securityCode.ts.
 * Dites oleh: tests/approvalTabs.test.ts, tests/uat024ApprovalsRefresh.test.ts, tests/reviewDeepLink.test.ts, dan
 * banyak tes lain yang membaca file ini sebagai teks (jadi komentar baru tidak boleh memuat pola yang dilarang tes).
 *
 * ANALOGI LARAVEL
 * Satu file ini = view Blade + Controller kecil yang digabung. State React (useState) ~ properti komponen Livewire:
 * bila nilainya berubah, tampilan digambar ulang tanpa memuat ulang halaman. `automationApi.xxx()` ~ memanggil API
 * Controller lewat HTTP. Polling berkala ~ `setInterval` + AJAX yang menyegarkan tabel.
 *
 * DAFTAR ISI
 *   - isMockMode          : true bila build memakai data demo (VITE_MOCK_MODE).
 *   - Route               : definisi rute /approvals (beforeLoad, head, validateSearch, component).
 *   - ApprovalRequest     : bentuk satu baris persetujuan yang dipakai halaman ini.
 *   - STAGE_STYLE         : ikon dan warna lencana tiap tahap kartu.
 *   - ApprovalsPage       : komponen halaman.
 *       loadData              : memuat daftar (layar Memuat atau diam-diam).
 *       efek polling          : menyegarkan daftar dan status agen secara berkala.
 *       handleReview, handleApproved, handleRejected : membuka layar Periksa dan menutup sesudah Setujui atau Tolak.
 *       handleOutcomeChanged  : sesudah tombol hasil akhir di kartu (sudah terkirim, tutup, ulangi).
 *       handleAgentRerun, handleConsentGranted, handleCodeSent, handleExtensionReconnected : sesudah aksi pada kartu agen.
 *       handleAnswersChanged  : menyinkronkan jawaban yang disunting.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Bagaimana sistem menjamin lamaran tidak terkirim tanpa persetujuan?
 *   J: Tidak ada kode di halaman ini yang mengirim lamaran. Backend baru memasukkan tugas ke antrean agen saat
 *      endpoint POST /api/approvals/:id/approve dipanggil oleh tombol Setujui di ApprovalReviewModal. Worker pun baru
 *      menekan Submit bila server menyalakan ALLOW_REAL_SUBMIT, dan ekstensi menunggu pengguna menekan Kirim Sekarang.
 *   T: Kenapa halaman memakai polling, bukan realtime Supabase?
 *   J: Menurut komentar di lib/approvalsRefresh.ts, tabel yang dibutuhkan tidak ada di publikasi realtime production,
 *      jadi halaman membaca ulang tiap 15 detik (5 detik saat menunggu kode keamanan atau 45 detik sesudah tindakan).
 *   T: Apa yang terjadi bila dua pembacaan data berlangsung bersamaan?
 *   J: Tiap pembacaan mengambil nomor urut dari `createLoadSequencer`. Hasil pembacaan yang bukan terbaru dibuang
 *      (`isCurrent(token)`), sehingga data lama tidak menimpa data baru.
 *   T: Apa isi parameter ?periksa=?
 *   J: id persetujuan. Setelah daftar termuat, halaman membuka layar Periksa untuk persetujuan itu sekali saja, lalu
 *      membersihkan alamat (`navigate` dengan `replace`).
 */

// createFileRoute = membuat rute berbasis file; redirect = mengalihkan halaman (dilempar dengan `throw`); Link = tautan
// internal tanpa muat ulang halaman; useNavigate = hook untuk berpindah halaman lewat kode.
import { createFileRoute, redirect, Link, useNavigate } from "@tanstack/react-router";
// findReviewTarget = mencari persetujuan yang cocok dengan id di ?periksa=; validateReviewSearch = menyaring query string.
import { findReviewTarget, validateReviewSearch } from "@/lib/reviewDeepLink";
// Hook React. useState = variabel yang bila berubah menggambar ulang layar; useEffect = kode yang jalan sesudah layar
// digambar (dan saat daftar dependensinya berubah); useRef = kotak penyimpan nilai yang TIDAK memicu gambar ulang.
import { useState, useEffect, useRef } from "react";
// Klien Supabase bersama (login, tabel, storage). Di file ini hanya dipakai untuk memeriksa sesi login di beforeLoad.
import { supabase } from "@/lib/supabase";
// Kerangka halaman aplikasi (menu samping dan kepala), dipakai semua halaman yang butuh login.
import AppShell from "@/components/app/AppShell";
// automationApi = pembungkus panggilan HTTP ke backend Fastify (daftar persetujuan, riwayat).
import { automationApi } from "@/services/automationApi";
// Layar Periksa: menampilkan surat dan jawaban formulir, tombol Setujui dan Tolak.
import ApprovalReviewModal from "@/components/ApprovalReviewModal";
// Panel "Kirim lewat Email" untuk persetujuan yang sudah disetujui.
import EmailApplyPanel from "@/components/EmailApplyPanel";
// Komponen kartu agen (semua tampil di dalam satu kartu persetujuan yang sudah disetujui): status agen, pertanyaan yang
// harus dijawab, kode keamanan, ringkasan jalan agen, kirim manual, tombol hasil akhir, dan banner klaim terkunci.
import AgentApplyStatus from "@/components/AgentApplyStatus";
import AgentQuestions from "@/components/AgentQuestions";
import AgentSecurityCode from "@/components/AgentSecurityCode";
import AgentManualSubmit from "@/components/AgentManualSubmit";
import AgentRunCard from "@/components/AgentRunCard";
import OutcomeActions, { type OutcomeChange } from "@/components/OutcomeActions";
import LockedClaimBanner from "@/components/LockedClaimBanner";
// Fungsi murni di src/lib (bisa dites tanpa browser): menjaga baris agen yang sudah terbaca, menerapkan hasil akhir secara
// lokal, teks daftar kosong, dan jeda polling kode keamanan.
import { keepAgentRowsWhenUnreadable } from "@/lib/agentApplyRows";
import { applyOutcomeLocally } from "@/lib/outcomeLocal";
import { pendingEmptyState } from "@/lib/approvalsEmpty";
import { CODE_POLL_MS, pollIntervalMs } from "@/lib/securityCode";
// Aturan polling dari approvalsRefresh.ts: jendela burst, teks memuat, penomor urut bacaan, penahan kartu yang statusnya
// belum terbaca, pembanding daftar, jeda berikutnya, dan penentu baca ulang saat kembali ke tab.
import {
  BURST_WINDOW_MS,
  STATUS_LOADING_NOTE,
  createLoadSequencer,
  heldApprovalIds,
  keepListIfSame,
  nextRefreshDelayMs,
  shouldRefreshOnReturn,
  statusLoadingCountText,
} from "@/lib/approvalsRefresh";
// loadEmailApplyData = membaca data pelengkap kartu langsung dari Supabase; emptyEmailApplyData = nilai awal (sedang memuat).
import { emptyEmailApplyData, loadEmailApplyData, type EmailApplyData } from "@/services/emailApplyService";
// platformLabel = nama platform yang ramah dibaca (mis. "linkedin" menjadi nama tampilan).
import { platformLabel } from "@/lib/platforms";
// Dari approvalTabs.ts: splitApprovalTabs memecah semua persetujuan menjadi tab Menunggu dan Riwayat, plus tahap (stage)
// tiap kartu; pendingBreakdown menghitung rincian tab Menunggu; placementContextFromData merakit konteks penempatan.
import { APPROVAL_HISTORY_LIMIT, isAgedUnverified, pendingBreakdown, placementContextFromData, splitApprovalTabs, type ApprovalStage } from "@/lib/approvalTabs";
// Catatan sisa masa berlaku persetujuan (persetujuan kedaluwarsa 24 jam sesudah dibuat).
import { approvalExpiryNote } from "@/lib/approvalExpiry";
import type { NotQueuedRoute } from "@/lib/approveOutcome";
// describeApiError = mengubah galat HTTP menjadi pesan Indonesia yang ramah pengguna.
import { describeApiError } from "@/lib/apiErrors";
import { ErrorState } from "@/components/ErrorState";
// Data contoh untuk mode demo (VITE_MOCK_MODE). Tidak dipakai di build produksi.
import { mockApprovals, mockApprovalHistory } from "@/mocks/mockData";
// Ikon dari pustaka lucide-react. `type LucideIcon` hanya tipe (dibuang saat kompilasi).
import {
  ShieldCheck, History, ChevronRight, Clock, CheckCircle2,
  XCircle, AlertCircle, Loader2, Sparkles, type LucideIcon
} from "lucide-react";
// loginSearchWithRedirect = menyusun `?redirect=<alamat asal>` agar sesudah login pengguna kembali ke halaman ini.
import { loginSearchWithRedirect } from "@/lib/authRedirect";

/**
 * isMockMode : true bila build dijalankan dengan VITE_MOCK_MODE="true" (mode demo: data contoh, tanpa backend, tanpa
 * wajib login). Dibaca saat dipanggil. Kalau diubah: mengembalikan false di mode demo membuat halaman memanggil backend yang tidak ada.
 */
const isMockMode = () => import.meta.env.VITE_MOCK_MODE === "true";

/**
 * Route : rute `/approvals`.
 *   - beforeLoad : jalan SEBELUM halaman digambar. Di mode demo dilewati. Selain itu `supabase.auth.getSession()` dipanggil;
 *     tanpa sesi, `throw redirect(...)` memindahkan ke /login dengan parameter redirect (padanan middleware `auth`).
 *   - head : judul tab browser.
 *   - validateSearch : `validateReviewSearch` menyaring query string menjadi { periksa?: string }.
 *   - component : ApprovalsPage.
 * Kalau diubah: menghapus beforeLoad membuat halaman terbuka tanpa login (data tetap dijaga RLS dan token di backend).
 */
export const Route = createFileRoute("/approvals")({
  beforeLoad: async ({ location }) => {
    if (isMockMode()) return;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw redirect({ to: "/login", search: loginSearchWithRedirect(location) });
  },
  head: () => ({ meta: [{ title: "Persetujuan Lamaran — Applify" }] }),
  // REQ-051: ?periksa=<id> membuka layar periksa persetujuan itu (lib/reviewDeepLink.ts).
  validateSearch: validateReviewSearch,
  component: ApprovalsPage,
});

// ApprovalRequest : bentuk satu baris persetujuan (tabel approval_requests) seperti yang dibaca halaman. Tanda `?` = boleh tidak ada.
interface ApprovalRequest {
  id: string;
  job_title: string;
  company: string;
  platform: string;
  status: string;
  expires_at: string;
  created_at: string;
  reviewed_at?: string;
  rejection_reason?: string;
  job_id?: string | null;
  application_id?: string | null;
  cover_letter?: string | null;
  resume_url?: string | null;
  /** approval_requests.answers (jsonb); dibersihkan normalizeAnswers() di modal Periksa. */
  answers?: unknown;
}

// StageStyle : pasangan ikon dan kelas warna untuk satu lencana tahap.
type StageStyle = { icon: LucideIcon; text: string };

// Lima kelas warna Tailwind (utility CSS) untuk lencana: kuning (perlu tindakan), hijau (sukses), merah (gagal), abu, biru.
const AMBER = 'bg-amber-100 text-amber-800 border-amber-200';
const GREEN = 'bg-green-100 text-green-800 border-green-200';
const RED = 'bg-red-100 text-red-800 border-red-200';
const GRAY = 'bg-gray-100 text-gray-800 border-gray-200';
const BLUE = 'bg-blue-100 text-blue-800 border-blue-200';

// STAGE_STYLE (di bawah): `Record<ApprovalStage, StageStyle>` memaksa SEMUA tahap di approvalTabs.ts punya gaya; bila tahap
// baru ditambah di sana dan lupa di sini, kompiler TypeScript menolak.
/** Ikon dan warna lencana per tahap (lib/approvalTabs.ts). Labelnya datang dari placement.label. */
const STAGE_STYLE: Record<ApprovalStage, StageStyle> = {
  review:          { icon: Clock,        text: AMBER },
  checking:        { icon: AlertCircle,  text: GRAY },
  not_started:     { icon: Clock,        text: GRAY },
  fill_yourself:   { icon: AlertCircle,  text: AMBER },
  send_by_email:   { icon: AlertCircle,  text: AMBER },
  processing:      { icon: Loader2,      text: BLUE },
  needs_action:    { icon: AlertCircle,  text: AMBER },
  filled_not_sent: { icon: AlertCircle,  text: AMBER },
  unverified:      { icon: AlertCircle,  text: AMBER },
  test_mode:       { icon: AlertCircle,  text: GRAY },
  failed_retry:    { icon: XCircle,      text: RED },
  sent:            { icon: CheckCircle2, text: GREEN },
  rejected:        { icon: XCircle,      text: RED },
  expired:         { icon: AlertCircle,  text: GRAY },
  replaced:        { icon: AlertCircle,  text: GRAY },
  closed:          { icon: XCircle,      text: GRAY },
};

/**
 * ApprovalsPage : komponen halaman /approvals.
 *
 * Tidak menerima props (halaman rute). Mengembalikan JSX (kerangka AppShell berisi judul, tab, daftar kartu, dan modal).
 *
 * State utama:
 *   - pendingApprovals, history : daftar dari backend. activeTab, tabKey, direction : tab aktif dan arah animasi geser.
 *   - loading, loadError : status pemuatan. selectedRequest, modalOpen : persetujuan yang sedang diperiksa.
 *   - emailData : data pelengkap kartu (status agen per persetujuan, Gmail, alamat lowongan, dst.) dari loadEmailApplyData.
 *   - consentIds, notQueuedIds : ingatan sementara halaman untuk persetujuan yang belum diantre.
 *
 * Alur kerja:
 *   1. Saat halaman dibuka, `loadData()` memuat persetujuan tertunda dan riwayat dari backend, lalu data pelengkap dari Supabase.
 *   2. Efek polling membaca ulang berkala supaya kartu baru dan perubahan status agen muncul sendiri.
 *   3. `splitApprovalTabs` menempatkan tiap persetujuan ke tab Menunggu atau Riwayat berdasarkan statusnya dan status agen.
 *   4. Tombol Periksa membuka ApprovalReviewModal. Setujui memanggil backend (di dalam modal), lalu `handleApproved`
 *      menutup modal dan memuat ulang.
 *   5. Kartu yang sudah disetujui menampilkan komponen agen sesuai kebutuhan (status, pertanyaan, kode keamanan, dst.).
 *
 * Efek samping : panggilan HTTP ke backend, pembacaan Supabase, timer polling, pengubahan alamat (?periksa=).
 * Kalau diubah: mengganti `loadData` menjadi tidak menunggu `loadSeq` membuat data lama bisa menimpa data baru;
 * menghapus filter `heldIds` membuat kartu yang statusnya belum terbaca sempat tampil salah ("Kedaluwarsa", dst.).
 */
function ApprovalsPage() {
  const [pendingApprovals, setPendingApprovals] = useState<ApprovalRequest[]>([]);
  const [history, setHistory] = useState<ApprovalRequest[]>([]);
  const [activeTab, setActiveTab] = useState<'pending' | 'history'>('pending');
  const [tabKey, setTabKey] = useState(0);
  const [direction, setDirection] = useState<'next' | 'prev'>('next');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [selectedRequest, setSelectedRequest] = useState<ApprovalRequest | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  // Data for the "Kirim lewat Email" action on approved history rows.
  const [emailData, setEmailData] = useState<EmailApplyData>(emptyEmailApplyData());
  // Pemuatan yang gagal membaca antrean tidak boleh mengosongkan baris agen yang sudah terbaca: kartu berganti-ganti
  // antara "Menunggu Ekstensi Browser" dan "Agen belum dijalankan" (temuan production 27 November 2026).
  const applyLoadedData = (next: EmailApplyData) => setEmailData((prev) => keepAgentRowsWhenUnreadable(prev, next));
  // Persetujuan yang jawaban approve-nya meminta izin ekstensi (lamaran belum diantre). Hanya ingatan halaman ini:
  // sesudah dimuat ulang, blok izin tampil karena persetujuan itu belum punya tugas agen.
  const [consentIds, setConsentIds] = useState<Set<string>>(() => new Set());
  // Persetujuan yang jawaban approve-nya queued false (LinkedIn, email langsung). Setelah dimuat ulang, jalurnya dibaca dari data lowongan.
  const [notQueuedIds, setNotQueuedIds] = useState<Map<string, NotQueuedRoute>>(() => new Map());

    // Urutan tab dipakai untuk menentukan arah animasi (geser ke kanan bila pindah ke tab yang lebih kanan).
  const tabOrder: ('pending' | 'history')[] = ['pending', 'history'];
  const handleTabChange = (tab: 'pending' | 'history') => {
    const currentIndex = tabOrder.indexOf(activeTab);
    const newIndex = tabOrder.indexOf(tab);
    setDirection(newIndex > currentIndex ? 'next' : 'prev');
    setActiveTab(tab);
    setTabKey(k => k + 1);
  };

    // Pemuatan awal sekali saat halaman dibuka (array dependensi kosong [] = hanya sekali setelah gambar pertama).
  useEffect(() => {
    loadData();
  }, []);

    // POLLING (penyegaran otomatis), efek di bawah: jeda dan aturannya ada di lib/approvalsRefresh.ts. Variabel ref
    // (awaitingCodeRef, loadingRef) menyimpan nilai terbaru untuk dibaca timer tanpa memicu efek berjalan ulang.
    // Penomor urut bacaan (`loadSeq`) dibuat sekali lewat `useState(createLoadSequencer)` (fungsi pembuat dipanggil sekali).
  // STATUS UAT-024: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat024ApprovalsRefresh.test.ts) | E2E BELUM
  // Halaman disegarkan sendiri: daftar persetujuan dan status agen dibaca ulang bersama (lib/approvalsRefresh.ts), dengan jeda 15 detik,
  // 5 detik saat menunggu kode keamanan, dan 5 detik selama 45 detik sesudah halaman dibuka atau sesudah pengguna bertindak. Tab yang
  // tidak terlihat berhenti, dan kembali ke tab membaca ulang segera. Sebelumnya hanya status agen yang disegarkan, dan hanya bila ada
  // tugas aktif, jadi kartu baru dan kartu yang baru disetujui menunggu muat ulang manual (UAT-024).
  const agentRows = Object.values(emailData.agent);
  const awaitingCode = pollIntervalMs(agentRows) === CODE_POLL_MS;
  const awaitingCodeRef = useRef(false);
  awaitingCodeRef.current = awaitingCode;
  const loadingRef = useRef(true);
  loadingRef.current = loading;
  const [loadSeq] = useState(createLoadSequencer);
  const burstUntil = useRef(Date.now() + BURST_WINDOW_MS);
  const lastRefreshAt = useRef<number | null>(null);
  const startBurst = () => {
    burstUntil.current = Date.now() + BURST_WINDOW_MS;
  };
    // Efek ini memasang timer berantai (setTimeout yang menjadwalkan dirinya lagi), pendengar kembali ke tab, dan fungsi
    // pembersih (return) yang menghentikan semuanya saat halaman ditutup. Di mode demo efek tidak jalan.
  useEffect(() => {
    if (isMockMode()) return;
    let stopped = false;
    let inFlight = false;
    let timer: number | undefined;
        // Satu putaran pembacaan. Dilewati bila sudah berhenti, ada pembacaan lain berjalan (`inFlight`), atau pemuatan awal belum selesai.
    const refresh = async () => {
      if (stopped || inFlight || loadingRef.current) return;
      inFlight = true;
      const token = loadSeq.begin();
      try {
                // Promise.all menjalankan dua panggilan backend BERSAMAAN dan menunggu keduanya selesai (lebih cepat daripada berurutan).
        const [pending, hist] = await Promise.all([
          automationApi.getPendingApprovals(),
          automationApi.getApprovalHistory({ limit: APPROVAL_HISTORY_LIMIT }),
        ]);
        if (stopped || !loadSeq.isCurrent(token)) return;
        const data = await loadEmailApplyData(hist as unknown as ApprovalRequest[]);
        // Bacaan yang lebih baru (tindakan pengguna) sudah dimulai: hasil ini lebih lama, jadi dibuang.
        if (stopped || !loadSeq.isCurrent(token)) return;
        lastRefreshAt.current = Date.now();
        setLoadError("");
                // keepListIfSame mengembalikan daftar LAMA bila isinya sama, supaya React tidak menggambar ulang kartu tanpa perubahan.
        setPendingApprovals((prev) => keepListIfSame(prev, pending as unknown as ApprovalRequest[]) as ApprovalRequest[]);
        setHistory((prev) => keepListIfSame(prev, hist as unknown as ApprovalRequest[]) as ApprovalRequest[]);
        applyLoadedData(data);
      } catch {
        // Bacaan latar yang gagal tidak mengganggu layar: data terakhir tetap dipakai dan bacaan berikutnya mencoba lagi.
        // Bacaan pertama yang hasilnya sudah dibuang lalu gagal juga tidak boleh menahan kartu di "Memuat status..." selamanya.
        setEmailData((d) => (d.agentLoading ? { ...d, agentLoading: false } : d));
      } finally {
        inFlight = false;
      }
    };
        // Menjadwalkan putaran berikutnya. Hanya membaca bila tab sedang terlihat (`visibilityState`), lalu menjadwalkan lagi.
    const schedule = () => {
      timer = window.setTimeout(async () => {
        if (document.visibilityState === "visible") await refresh();
        if (!stopped) schedule();
      }, nextRefreshDelayMs({ awaitingCode: awaitingCodeRef.current, burst: Date.now() < burstUntil.current }));
    };
        // Saat pengguna kembali ke tab atau jendela, baca ulang segera bila bacaan terakhir sudah cukup lama.
    const onReturn = () => {
      if (document.visibilityState === "visible" && shouldRefreshOnReturn(lastRefreshAt.current, Date.now())) void refresh();
    };
    schedule();
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
    };
  }, [loadSeq]);

  // Sesudah backend menerima kode keamanan: baca status agen sekarang juga, tanpa menunggu putaran berikutnya.
  const handleCodeSent = () => {
    startBurst();
    if (isMockMode()) return;
    loadEmailApplyData(history).then(applyLoadedData).catch(() => {});
  };

  // UAT-048: sesudah tombol Hubungkan ulang ekstensi berhasil, baca status tugas sekarang juga (alasan menunggu hilang dari kartu).
  const handleExtensionReconnected = () => {
    startBurst();
    if (isMockMode()) return;
    loadEmailApplyData(history).then(applyLoadedData).catch(() => {});
  };

  // Sesudah pengguna menjawab pertanyaan agen dan backend menerima tugas ulang: tandai tugasnya menunggu
  // (supaya status berubah dan polling jalan), lalu baca status sebenarnya dari database.
  const handleAgentRerun = (approvalId: string) => {
    startBurst();
    // queue_created_at null: awal tugas baru belum terbaca, jadi log lama tidak dianggap lebih baru dan formulir pertanyaan tetap tersembunyi.
    setEmailData((d) => ({ ...d, agent: { ...d.agent, [approvalId]: { ...d.agent[approvalId], status: 'pending', error_message: null, queue_created_at: null, heartbeat_at: null, queue_updated_at: null } } }));
  };

  // Sesudah pengguna mengizinkan Ekstensi Browser dan backend mengantre tugasnya: tandai menunggu ekstensi (status berubah,
  // polling jalan), lalu baca status sebenarnya dari database.
  const handleConsentGranted = (approvalId: string) => {
    startBurst();
    setConsentIds((ids) => {
      if (!ids.has(approvalId)) return ids;
      const next = new Set(ids);
      next.delete(approvalId);
      return next;
    });
    setEmailData((d) => ({ ...d, agent: { ...d.agent, [approvalId]: { status: 'pending', job_type: 'extension_apply', error_message: null, fields_filled: null } } }));
    if (isMockMode()) return;
    loadEmailApplyData(history).then(applyLoadedData).catch(() => {});
  };

    /**
     * loadData : memuat persetujuan tertunda dan riwayat.
     * Parameter : `opts.quiet` (true = tanpa layar "Memuat", dipakai tombol muat ulang dan sesudah tindakan di kartu).
     * Langkah: (1) ambil nomor urut bacaan; (2) di mode demo pakai data contoh; (3) panggil backend untuk pending dan riwayat
     * secara paralel; (4) buang hasil bila sudah ada bacaan yang lebih baru; (5) simpan daftar; (6) muat data pelengkap kartu
     * di latar belakang (kegagalannya tidak menghentikan halaman); (7) bila galat, kosongkan daftar dan tampilkan pesan
     * dengan tombol Coba lagi. `finally` memastikan layar Memuat berhenti hanya oleh bacaan terbaru.
     * Efek samping : mengubah state, memanggil backend dan Supabase.
     */
  const loadData = async (opts: { quiet?: boolean } = {}) => {
    // quiet: muat ulang tanpa layar "Memuat", untuk tombol Muat ulang status dan sesudah tindakan di kartu.
    if (!opts.quiet) setLoading(true);
    setLoadError("");
    // STATUS UAT-024: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat024ApprovalsRefresh.test.ts) | E2E BELUM
    // Bacaan ini yang terbaru: bacaan latar yang masih berjalan dibuang hasilnya (lib/approvalsRefresh.ts), dan sebaliknya.
    const token = loadSeq.begin();
    try {
      if (isMockMode()) {
        setPendingApprovals(mockApprovals as unknown as ApprovalRequest[]);
        setHistory(mockApprovalHistory as unknown as ApprovalRequest[]);
        loadEmailApplyData(mockApprovalHistory as unknown as ApprovalRequest[]).then(applyLoadedData).catch(() => {});
        setLoading(false);
        return;
      }
            // Dua panggilan HTTP paralel. `limit` membatasi jumlah baris riwayat (APPROVAL_HISTORY_LIMIT).
      const [pending, hist] = await Promise.all([
        automationApi.getPendingApprovals(),
        automationApi.getApprovalHistory({ limit: APPROVAL_HISTORY_LIMIT }),
      ]);
      // Bacaan yang lebih baru sudah dimulai (bacaan latar atau tindakan pengguna): hasil ini lebih lama.
      if (!loadSeq.isCurrent(token)) return;
      setPendingApprovals(pending as unknown as ApprovalRequest[]);
      setHistory(hist as unknown as ApprovalRequest[]);
      lastRefreshAt.current = Date.now();
      // Best effort: without it the email action just stays disabled with an explanation.
      loadEmailApplyData(hist as unknown as ApprovalRequest[]).then((data) => {
        if (loadSeq.isCurrent(token)) applyLoadedData(data);
      }).catch((err) => {
        // Data lama tetap dipakai: layar kosong lebih menyesatkan daripada status yang sedikit tertinggal.
        console.warn('[approvals] email action data unavailable:', err);
        // STATUS UAT-055: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat055ElevenLabsCard.test.ts) | E2E BELUM
        // Bacaan pertama gagal: kartu berhenti berlabel "Memuat status..." dan jujur berkata "Status belum terbaca".
        setEmailData((d) => (d.agentLoading ? { ...d, agentLoading: false } : d));
      });
    } catch (error) {
      // Bacaan yang sudah dikalahkan bacaan lebih baru tidak boleh mengosongkan daftar atau menampilkan galat.
      if (!loadSeq.isCurrent(token)) return;
      // Tanpa data contoh: galat ditampilkan di halaman dengan tombol "Coba lagi".
      setPendingApprovals([]);
      setHistory([]);
      setLoadError(describeApiError(error, 'Daftar persetujuan belum bisa dimuat.'));
    } finally {
      // Hanya bacaan terbaru yang mengakhiri layar "Memuat". Bacaan yang dikalahkan (misalnya pemuatan ganda saat pengembangan)
      // membiarkan layar tetap memuat, supaya tautan periksa (?periksa=) tidak dibaca dari daftar yang masih kosong.
      if (loadSeq.isCurrent(token)) setLoading(false);
    }
  };

    // handleReview : membuka layar Periksa untuk satu persetujuan.
  const handleReview = (request: ApprovalRequest) => {
    setSelectedRequest(request);
    setModalOpen(true);
  };

    // DEEP LINK ?periksa=<id> (di bawah): efek ini berjalan setiap `reviewSearch.periksa`, `loading`, atau `pendingApprovals`
    // berubah. Setelah daftar termuat ia mencari persetujuannya (findReviewTarget), membuka layar Periksa, lalu mengganti
    // alamat menjadi /approvals polos. Penjaga `deepLinkHandled` (useRef) membuat ini hanya jalan sekali.
  // STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/reviewDeepLink.test.ts, e2e approvals-deeplink.spec) | E2E BELUM
  // Dari tombol "Periksa sekarang" di modal Lamar: buka layar periksa sekali sesudah daftar termuat, lalu bersihkan alamat.
  const reviewSearch = Route.useSearch();
  const navigate = useNavigate();
  const deepLinkHandled = useRef(false);
  useEffect(() => {
    if (!reviewSearch.periksa || loading || deepLinkHandled.current) return;
    deepLinkHandled.current = true;
    const target = findReviewTarget(pendingApprovals, reviewSearch.periksa);
    if (target) handleReview(target);
    navigate({ to: "/approvals", search: {}, replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewSearch.periksa, loading, pendingApprovals]);

    // handleApproved : dipanggil modal sesudah Setujui berhasil. Memulai "burst" (polling rapat 45 detik), menutup modal, mencatat
    // kasus khusus (izin ekstensi atau tidak diantre), lalu memuat ulang daftar.
  const handleApproved = (result?: { consentRequired: boolean; notQueued?: NotQueuedRoute | null }) => {
    startBurst();
    const approvedId = selectedRequest?.id;
    setModalOpen(false);
    setSelectedRequest(null);
    // Jawaban lama backend (extension_consent_required): lamaran belum diantre, jadi kartunya tetap di tab Menunggu dan
    // menawarkan "Lanjutkan di ekstensi". Backend sekarang mengantre sendiri sesudah Setujui, jadi cabang ini jarang jalan.
    if (result?.consentRequired && approvedId) {
      setConsentIds((ids) => new Set(ids).add(approvedId));
    }
    if (result?.notQueued && approvedId) {
      const route = result.notQueued;
      setNotQueuedIds((m) => new Map(m).set(approvedId, route));
    }
    loadData(); // the modal already confirmed the approval with a toast
  };

    // handleOutcomeChanged (di bawah): dipanggil kartu sesudah pengguna memilih hasil ("sudah terkirim", "tutup", "ulangi", ...).
  // Sesudah tindakan di kartu (lib/outcomeActions.ts): backend sudah menulis, jadi baca ulang daftarnya.
  const handleOutcomeChanged = async (approvalId: string, change: OutcomeChange) => {
    startBurst();
    if (change === "rerun") handleAgentRerun(approvalId);
    if (change === "continue_extension") handleConsentGranted(approvalId);
    // "Belum terkirim, ulangi" membuat persetujuan baru di tab Menunggu: tunjukkan langsung.
    if (change === "retry_fresh") handleTabChange("pending");
    // STATUS UAT-012: SELESAI | unit+integrasi LOLOS (tests/outcomeLocal.test.ts) | E2E LOLOS 2026-12-03 oleh Claude (kartu Supabase pindah ke Riwayat begitu server menjawab, bukti vault 51) | BEKU: jangan ubah
    // Sudah terkirim / Tutup: kartu langsung pindah ke Riwayat tanpa menunggu data log yang lambat (UAT-012).
    setEmailData((d) => applyOutcomeLocally(d, approvalId, change));
    await loadData({ quiet: true });
  };

    // handleAnswersChanged (di bawah): memperbarui jawaban pada daftar dan pada persetujuan yang sedang dibuka tanpa
    // mengubah objek lama (`map` dan spread `{ ...r, answers }` membuat objek baru, jadi React mendeteksi perubahan).
  // STATUS UAT-062: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-04 oleh Claude (kartu persetujuan Manatal Team Online IT Tester (Yogyakarta), jawaban disunting lalu terkirim, persetujuan cd5d59ff, bukti vault 51) | BEKU: jangan ubah
  // Sesudah satu jawaban formulir disunting: daftar dan persetujuan yang sedang dibuka memakai jawaban terbaru, jadi membuka
  // Periksa lagi menampilkan teks yang tersimpan, bukan salinan lama.
  const handleAnswersChanged = (approvalId: string, answers: unknown) => {
    setPendingApprovals((list) => list.map((r) => (r.id === approvalId ? { ...r, answers } : r)));
    setSelectedRequest((r) => (r && r.id === approvalId ? { ...r, answers } : r));
  };

    // handleRejected : modal menolak persetujuan; tutup modal dan muat ulang.
  const handleRejected = () => {
    setModalOpen(false);
    setSelectedRequest(null);
    loadData();
  };

    // Layar pemuatan awal: spinner dan teks, tanpa daftar.
  if (loading) {
    return (
      <AppShell>
        <div className="flex items-center justify-center h-[60vh]" role="status" aria-live="polite">
          <Loader2 className="h-8 w-8 animate-spin text-[#0A5BE0]" aria-hidden="true" />
          <span className="ml-3 text-muted-foreground">Memuat daftar persetujuan...</span>
        </div>
      </AppShell>
    );
  }

    // Layar galat pemuatan: pesan dan tombol Coba lagi (ErrorState memanggil loadData).
  if (loadError) {
    return (
      <AppShell>
        <header className="mb-6">
          <h1 className="text-2xl md:text-3xl font-bold">Persetujuan Lamaran</h1>
        </header>
        <ErrorState title="Daftar persetujuan belum bisa dimuat" message={loadError} onRetry={() => loadData()} />
      </AppShell>
    );
  }

    // MENYUSUN DAFTAR KARTU (render): gabungkan pending dan riwayat; `heldIds` = persetujuan yang disetujui tetapi status agennya
    // belum terbaca (ditahan, tidak ditempatkan); `splitApprovalTabs` membagi sisanya ke tab Menunggu dan Riwayat berdasarkan
    // tahap; `displayApprovals` = daftar untuk tab aktif; `pendingParts` = rincian angka untuk tab Menunggu.
  // Menunggu memuat yang belum selesai (termasuk yang sudah disetujui tetapi belum terkirim). Riwayat hanya yang terkirim atau ditutup.
  const notQueuedFor = (id: string): NotQueuedRoute | null => notQueuedIds.get(id) ?? emailData.notQueued[id] ?? null;
  // STATUS BL-023: SELESAI | unit+integrasi LOLOS (tests/uat024ApprovalsRefresh.test.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (/approvals tampil "Memuat daftar persetujuan..." lalu kartu aktif tanpa kedip "Status belum terbaca", bukti vault 51) | BEKU: jangan ubah
  // Selama bacaan status agen yang pertama berjalan, persetujuan yang sudah disetujui belum ditempatkan di tab mana pun dan tidak
  // dihitung: tebakannya ("Status belum terbaca", "Kedaluwarsa", kartu yang sebenarnya sudah selesai tampak perlu tindakan, layar
  // kosong "Semua sudah diperiksa") berganti begitu data tiba. Satu baris "Memuat status..." menggantikannya (lib/approvalsRefresh.ts).
  const allApprovals = [...pendingApprovals, ...history];
  const heldIds = heldApprovalIds(allApprovals, emailData);
  const tabs = splitApprovalTabs(allApprovals.filter((a) => !heldIds.has(a.id)), (a) =>
    placementContextFromData(emailData, a.id, { consentRequired: consentIds.has(a.id), notQueued: notQueuedIds.get(a.id) }),
  );
  const displayApprovals = activeTab === 'pending' ? tabs.pending : tabs.history;
  const pendingParts = pendingBreakdown(tabs);

    // STRUKTUR TAMPILAN (JSX di bawah):
    //   1. AppShell membungkus semuanya (menu samping + kepala halaman).
    //   2. Judul dan kalimat penjelas bahwa tidak ada lamaran dikirim sebelum disetujui.
    //   3. Dua tombol tab (Menunggu, Riwayat) dengan hitungan; selama status agen belum terbaca hitungan memakai tanda "...".
    //   4. Baris "Memuat status..." (bila ada kartu ditahan) dan rincian jumlah tab Menunggu.
    //   5. Daftar kartu persetujuan, atau teks kosong (belum ada persetujuan, semua sudah diperiksa, belum ada riwayat).
    //      Tiap kartu: judul, lencana tahap (STAGE_STYLE), platform, catatan masa berlaku, lalu komponen agen
    //      (AgentApplyStatus, AgentSecurityCode, AgentQuestions, AgentRunCard, AgentManualSubmit, LockedClaimBanner,
    //      OutcomeActions, EmailApplyPanel) yang tampil sesuai status; tombol Periksa hanya pada tahap "review".
    //   6. ApprovalReviewModal bila ada persetujuan yang dipilih.
    // Animasi geser tab memakai `key={tabKey}` supaya React membuat ulang bagian itu setiap ganti tab.
  return (
    <AppShell>
      <header className="mb-6">
        <h1 className="text-2xl md:text-3xl font-bold">Persetujuan Lamaran</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Periksa draf lamaran yang disiapkan AI. Tidak ada lamaran yang dikirim sebelum kamu menyetujuinya di sini.
        </p>
      </header>

      {/* Tabs */}
      <div className="flex gap-2 mb-6">
        {[
          { key: 'pending' as const, label: 'Menunggu', icon: ShieldCheck, count: heldIds.size > 0 ? '…' : tabs.pending.length },
          { key: 'history' as const, label: 'Riwayat', icon: History, count: heldIds.size > 0 ? '…' : tabs.history.length },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              onClick={() => handleTabChange(tab.key)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 ${
                isActive
                  ? 'bg-[#0A5BE0] text-white shadow-lg shadow-[#0A5BE0]/20'
                  : 'bg-black/[4%] text-muted-foreground border-2 border-black/[8%] hover:bg-black/[7%]'
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
              <span className={`text-xs px-1.5 py-0.5 rounded-full ${isActive ? 'bg-white/20' : 'bg-black/[6%]'}`}>
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Rincian tab Menunggu: angka yang sama dengan hitungan di Beranda, ditambah yang sudah disetujui tetapi belum selesai */}
      {heldIds.size > 0 && (
        <div role="status" aria-live="polite" data-testid="approvals-status-loading" className="mb-4 flex items-center gap-2 rounded-xl border-2 border-black/[8%] bg-white px-3 py-2.5 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0A5BE0]" aria-hidden="true" />
          <span className="font-medium text-foreground">{STATUS_LOADING_NOTE}</span>
          <span>{statusLoadingCountText(heldIds.size)}</span>
        </div>
      )}

      {activeTab === 'pending' && pendingParts.total > 0 && heldIds.size === 0 && (
        <p data-testid="pending-breakdown" className="mb-4 text-xs text-muted-foreground">
          {pendingParts.review} menunggu keputusanmu
          {pendingParts.inProgress > 0 ? `, ${pendingParts.inProgress} sudah disetujui tetapi belum selesai (diproses agen atau butuh tindakanmu).` : '.'}
          {' '}Yang masa berlakunya habis ada di tab Riwayat.
        </p>
      )}

      {/* Content */}
      <div key={tabKey} className={direction === 'next' ? 'animate-slide-right' : 'animate-slide-left'}>
      {displayApprovals.length === 0 && heldIds.size > 0 ? null : displayApprovals.length === 0 ? (
        <div className="text-center py-16 rounded-2xl border-2 border-dashed border-black/[8%]">
          {activeTab === 'pending' ? (() => {
            // Belum pernah ada persetujuan: bukan "semua sudah diperiksa", karena belum ada yang diperiksa.
            const empty = pendingEmptyState(tabs.history.length);
            return (
              <>
                <div className={`h-12 w-12 rounded-full grid place-items-center mx-auto mb-4 ${empty.kind === 'all_checked' ? 'bg-green-100' : 'bg-black/[5%]'}`}>
                  {empty.kind === 'all_checked'
                    ? <CheckCircle2 className="h-6 w-6 text-green-500" />
                    : <ShieldCheck className="h-6 w-6 text-muted-foreground" />}
                </div>
                <h3 className="text-lg font-semibold mb-2" data-testid="pending-empty-title">{empty.title}</h3>
                <p className="text-sm text-muted-foreground max-w-md mx-auto">{empty.body}</p>
                <Link to="/jobs" className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-[#0A5BE0] px-5 text-sm font-semibold text-white hover:bg-[#0256d3] transition">Cari lowongan</Link>
              </>
            );
          })() : (
            <>
              <div className="h-12 w-12 rounded-full bg-black/[5%] grid place-items-center mx-auto mb-4">
                <History className="h-6 w-6 text-muted-foreground" />
              </div>
              <h3 className="text-lg font-semibold mb-2">Belum ada riwayat</h3>
              <p className="text-sm text-muted-foreground">
                Lamaran yang sudah terkirim, kamu tolak, kamu tutup, atau kedaluwarsa akan muncul di sini.
              </p>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {displayApprovals.map(({ item: request, placement }, i) => {
                        // Per kartu: `placement` (dari splitApprovalTabs) berisi tahap, label, dan tab; boolean di bawah menentukan komponen mana yang tampil.
            const config = STAGE_STYLE[placement.stage];
            const StatusIcon = config.icon;
            const approved = request.status === 'approved';
            // Masa berlaku habis: tanpa pertanyaan, unggahan, kode, atau tombol lanjut. Hanya penjelasan dan ajukan lagi.
            // STATUS UAT-016: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat016UnverifiedCards.test.ts) | E2E BELUM
            // Kecuali kirim belum terkonfirmasi yang sudah lama: hasilnya tidak pasti, jadi kartu tetap berbicara soal itu
            // (bukan "agen tidak mengirim apa pun" dan bukan ajak ajukan lagi) dengan tiga tindakannya.
            const agedUnverified = approved && isAgedUnverified(placement, emailData.agent[request.id]);
            const expired = approved && placement.stage === 'expired' && !agedUnverified;
            // Sudah tercatat terkirim: percobaan agen yang lebih lama tidak boleh lagi meminta jawaban, kode, atau langkah.
            const isSent = placement.stage === 'sent';
            // Bacaan status agen yang pertama masih berjalan: kartu disetujui menunggu, tanpa tombol dan tanpa ringkasan agen (UAT-055).
            const statusLoading = approved && placement.stage === 'checking' && emailData.agentLoading === true && !emailData.agent[request.id];
            const sentVia = isSent
              ? (emailData.manual.has(request.id) ? 'manual' as const : emailData.sentAction[request.id] === 'email_apply' ? 'email' as const : 'agent' as const)
              : null;
            return (
              <div
                key={request.id}
                className="rounded-2xl border-2 border-[#999999] bg-white p-4 hover:border-[#0A5BE0]/40 hover:shadow-md transition-all duration-200 group"
                style={{ animation: `fadeInUp 0.35s ease-out ${i * 0.05}s both` }}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-bold truncate">{request.job_title}</h3>
                      <span className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-medium border ${config.text}`}>
                        <StatusIcon className={`h-3 w-3${placement.stage === 'processing' ? ' animate-spin' : ''}`} aria-hidden="true" />
                        {placement.label}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-black/[4%] text-muted-foreground border-2 border-black/[6%]">
                        <Sparkles className="h-3 w-3" />
                        {platformLabel(request.platform)}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">{request.company}</p>
                    <div className="flex items-center gap-3 mt-2 text-xs text-muted-foreground flex-wrap">
                      {(placement.tab === 'pending' || placement.stage === 'expired') && approvalExpiryNote(request.expires_at) && (
                        <span className="inline-flex items-center gap-1" data-testid="approval-expiry-note">
                          <Clock className="h-3 w-3" />
                          {approvalExpiryNote(request.expires_at)}
                        </span>
                      )}
                      {placement.tab === 'history' && request.reviewed_at && (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          Ditinjau {new Date(request.reviewed_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <History className="h-3 w-3" />
                        Dibuat {new Date(request.created_at).toLocaleDateString('id-ID')}
                      </span>
                    </div>
                    {request.rejection_reason && (
                      <p className="mt-2 text-xs text-red-600 bg-red-50 p-2 rounded-lg border-2 border-red-100">
                        Alasan: {request.rejection_reason}
                      </p>
                    )}
                    {approved && (
                      <AgentApplyStatus row={emailData.agent[request.id]} jobUrl={emailData.jobUrls[request.id]} agentKnown={emailData.agentKnown} agentLoading={statusLoading} notQueued={notQueuedFor(request.id)} expired={expired} sentVia={sentVia} onExtensionReconnected={handleExtensionReconnected} />
                    )}
                    {approved && !expired && !isSent && (
                      <AgentSecurityCode approvalId={request.id} row={emailData.agent[request.id]} onRerun={handleAgentRerun} onCodeSent={handleCodeSent} />
                    )}
                    {approved && !expired && !isSent && (
                      <AgentQuestions approvalId={request.id} row={emailData.agent[request.id]} onRerun={handleAgentRerun} />
                    )}
                    {/* STATUS UAT-055: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat055ElevenLabsCard.test.ts) | E2E BELUM */}
                    {/* Ringkasan jalan agen baru tampil sesudah status agen terbaca (bukan saat memuat atau gagal baca), dan dicek terhadap log isian ekstensi (kolom wajib kosong mengalahkan "sudah lengkap"). */}
                    {approved && !expired && !isSent && placement.stage !== 'checking' && <AgentRunCard approvalId={request.id} formFacts={emailData.agent[request.id] ?? null} />}
                    {approved && !expired && !isSent && (
                      <AgentManualSubmit
                        approvalId={request.id}
                        row={emailData.agent[request.id]}
                        jobUrl={emailData.jobUrls[request.id]}
                        coverLetter={request.cover_letter ?? null}
                        onRerun={handleAgentRerun}
                      />
                    )}
                    {approved && (
                      <LockedClaimBanner approvalId={request.id} row={emailData.agent[request.id]} onResolved={() => loadData({ quiet: true })} />
                    )}
                    {!statusLoading && <OutcomeActions
                      approvalId={request.id}
                      stage={placement.stage}
                      approvalStatus={request.status}
                      row={emailData.agent[request.id]}
                      jobUrl={emailData.jobUrls[request.id]}
                      platform={request.platform}
                      onChanged={(change) => handleOutcomeChanged(request.id, change)}
                      onShowPending={() => handleTabChange("pending")}
                    />}
                    {approved && (() => {
                      const agentRow = emailData.agent[request.id];
                      const blockedByAgent =
                        agentRow?.claim_state === 'locked_stuck'
                          ? 'locked_stuck' as const
                          : agentRow?.log_status === 'submit_unverified' || agentRow?.submit_blocked === 'prior_unverified'
                            ? 'submit_unverified' as const
                            : null;
                      return (
                        <EmailApplyPanel
                          approval={request}
                          gmailConnected={emailData.gmail}
                          gmailEmail={emailData.gmailEmail}
                          used={emailData.used.has(request.id)}
                          job={emailData.jobs[request.id]}
                          suggestions={emailData.suggestions[request.id]}
                          testMode={emailData.testMode.has(request.id)}
                          plan={emailData.attachmentPlans[request.id]}
                          sent={emailData.sentAttachments[request.id]}
                          agentBlockedReason={blockedByAgent}
                          onQueued={(id) =>
                            setEmailData((d) => ({ ...d, jobs: { ...d.jobs, [id]: { status: 'pending', error_message: null } } }))
                          }
                        />
                      );
                    })()}
                  </div>
                  {placement.stage === 'review' && (
                    <button
                      onClick={() => handleReview(request)}
                      className="min-h-11 px-4 rounded-lg bg-[#0A5BE0] text-white text-sm font-semibold hover:bg-[#0256d3] transition inline-flex items-center gap-1.5 shrink-0 group-hover:shadow-md hover:-translate-y-0.5"
                    >
                      Periksa <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      </div>

      {selectedRequest && (
        <ApprovalReviewModal
          request={selectedRequest as any}
          jobUrl={emailData.jobUrls[selectedRequest.id]}
          open={modalOpen}
          onClose={() => {
            setModalOpen(false);
            setSelectedRequest(null);
          }}
          onApproved={handleApproved}
          onRejected={handleRejected}
          onAnswersChanged={handleAnswersChanged}
        />
      )}
    </AppShell>
  );
}

// Ekspor bawaan (default) komponen halaman, tambahan selain ekspor bernama `Route` di atas.
export default ApprovalsPage;

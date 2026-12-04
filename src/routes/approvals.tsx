import { createFileRoute, redirect, Link, useNavigate } from "@tanstack/react-router";
import { findReviewTarget, validateReviewSearch } from "@/lib/reviewDeepLink";
import { useState, useEffect, useRef } from "react";
import { supabase } from "@/lib/supabase";
import AppShell from "@/components/app/AppShell";
import { automationApi } from "@/services/automationApi";
import ApprovalReviewModal from "@/components/ApprovalReviewModal";
import EmailApplyPanel from "@/components/EmailApplyPanel";
import AgentApplyStatus from "@/components/AgentApplyStatus";
import AgentQuestions from "@/components/AgentQuestions";
import AgentSecurityCode from "@/components/AgentSecurityCode";
import AgentManualSubmit from "@/components/AgentManualSubmit";
import AgentRunCard from "@/components/AgentRunCard";
import OutcomeActions, { type OutcomeChange } from "@/components/OutcomeActions";
import LockedClaimBanner from "@/components/LockedClaimBanner";
import { keepAgentRowsWhenUnreadable } from "@/lib/agentApplyRows";
import { applyOutcomeLocally } from "@/lib/outcomeLocal";
import { pendingEmptyState } from "@/lib/approvalsEmpty";
import { CODE_POLL_MS, pollIntervalMs } from "@/lib/securityCode";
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
import { emptyEmailApplyData, loadEmailApplyData, type EmailApplyData } from "@/services/emailApplyService";
import { platformLabel } from "@/lib/platforms";
import { APPROVAL_HISTORY_LIMIT, isAgedUnverified, pendingBreakdown, placementContextFromData, splitApprovalTabs, type ApprovalStage } from "@/lib/approvalTabs";
import { approvalExpiryNote } from "@/lib/approvalExpiry";
import type { NotQueuedRoute } from "@/lib/approveOutcome";
import { describeApiError } from "@/lib/apiErrors";
import { ErrorState } from "@/components/ErrorState";
import { mockApprovals, mockApprovalHistory } from "@/mocks/mockData";
import {
  ShieldCheck, History, ChevronRight, Clock, CheckCircle2,
  XCircle, AlertCircle, Loader2, Sparkles, type LucideIcon
} from "lucide-react";
import { loginSearchWithRedirect } from "@/lib/authRedirect";

const isMockMode = () => import.meta.env.VITE_MOCK_MODE === "true";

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

type StageStyle = { icon: LucideIcon; text: string };

const AMBER = 'bg-amber-100 text-amber-800 border-amber-200';
const GREEN = 'bg-green-100 text-green-800 border-green-200';
const RED = 'bg-red-100 text-red-800 border-red-200';
const GRAY = 'bg-gray-100 text-gray-800 border-gray-200';
const BLUE = 'bg-blue-100 text-blue-800 border-blue-200';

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

  const tabOrder: ('pending' | 'history')[] = ['pending', 'history'];
  const handleTabChange = (tab: 'pending' | 'history') => {
    const currentIndex = tabOrder.indexOf(activeTab);
    const newIndex = tabOrder.indexOf(tab);
    setDirection(newIndex > currentIndex ? 'next' : 'prev');
    setActiveTab(tab);
    setTabKey(k => k + 1);
  };

  useEffect(() => {
    loadData();
  }, []);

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
  useEffect(() => {
    if (isMockMode()) return;
    let stopped = false;
    let inFlight = false;
    let timer: number | undefined;
    const refresh = async () => {
      if (stopped || inFlight || loadingRef.current) return;
      inFlight = true;
      const token = loadSeq.begin();
      try {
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
    const schedule = () => {
      timer = window.setTimeout(async () => {
        if (document.visibilityState === "visible") await refresh();
        if (!stopped) schedule();
      }, nextRefreshDelayMs({ awaitingCode: awaitingCodeRef.current, burst: Date.now() < burstUntil.current }));
    };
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

  const handleReview = (request: ApprovalRequest) => {
    setSelectedRequest(request);
    setModalOpen(true);
  };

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

  // STATUS UAT-062: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-04 oleh Claude (kartu persetujuan Manatal Team Online IT Tester (Yogyakarta), jawaban disunting lalu terkirim, persetujuan cd5d59ff, bukti vault 51) | BEKU: jangan ubah
  // Sesudah satu jawaban formulir disunting: daftar dan persetujuan yang sedang dibuka memakai jawaban terbaru, jadi membuka
  // Periksa lagi menampilkan teks yang tersimpan, bukan salinan lama.
  const handleAnswersChanged = (approvalId: string, answers: unknown) => {
    setPendingApprovals((list) => list.map((r) => (r.id === approvalId ? { ...r, answers } : r)));
    setSelectedRequest((r) => (r && r.id === approvalId ? { ...r, answers } : r));
  };

  const handleRejected = () => {
    setModalOpen(false);
    setSelectedRequest(null);
    loadData();
  };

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

export default ApprovalsPage;

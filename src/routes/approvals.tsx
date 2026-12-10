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
// AgentQuestions: formulir untuk menjawab pertanyaan yang diajukan agen saat portal lowongan meminta data tambahan.
import AgentQuestions from "@/components/AgentQuestions";
// AgentSecurityCode: kotak untuk memasukkan kode keamanan (OTP) yang diminta portal lowongan.
import AgentSecurityCode from "@/components/AgentSecurityCode";
// AgentManualSubmit: jalur kirim manual, pengguna mengirim sendiri sementara agen menyiapkan isiannya.
import AgentManualSubmit from "@/components/AgentManualSubmit";
// AgentRunCard: ringkasan jalan agen (kolom formulir apa yang terisi dan apa yang masih kosong).
import AgentRunCard from "@/components/AgentRunCard";
// OutcomeActions: tombol hasil akhir di kartu. `type OutcomeChange` = jenis perubahan hasil (hanya tipe, dibuang saat kompilasi).
import OutcomeActions, { type OutcomeChange } from "@/components/OutcomeActions";
// LockedClaimBanner: banner untuk tugas agen yang terkunci atau macet, dengan tombol penyelesaiannya.
import LockedClaimBanner from "@/components/LockedClaimBanner";
// Fungsi murni di src/lib (bisa dites tanpa browser): menjaga baris agen yang sudah terbaca, menerapkan hasil akhir secara
// lokal, teks daftar kosong, dan jeda polling kode keamanan.
// keepAgentRowsWhenUnreadable: gabung data lama dan baru agar baris agen yang sudah terbaca tidak hilang bila bacaan baru gagal.
import { keepAgentRowsWhenUnreadable } from "@/lib/agentApplyRows";
// applyOutcomeLocally: mengubah state halaman seketika sesudah pengguna memilih hasil akhir, tanpa menunggu server.
import { applyOutcomeLocally } from "@/lib/outcomeLocal";
// pendingEmptyState: memilih teks daftar kosong (belum pernah ada persetujuan atau semua sudah diperiksa).
import { pendingEmptyState } from "@/lib/approvalsEmpty";
// CODE_POLL_MS = jeda polling saat menunggu kode keamanan; pollIntervalMs = menghitung jeda dari baris agen.
import { CODE_POLL_MS, pollIntervalMs } from "@/lib/securityCode";
// Aturan polling dari approvalsRefresh.ts: jendela burst, teks memuat, penomor urut bacaan, penahan kartu yang statusnya
// belum terbaca, pembanding daftar, jeda berikutnya, dan penentu baca ulang saat kembali ke tab.
import {
  // BURST_WINDOW_MS: lama jendela polling rapat sesudah halaman dibuka atau sesudah pengguna bertindak.
  BURST_WINDOW_MS,
  // STATUS_LOADING_NOTE: teks baris "Memuat status..." untuk kartu yang statusnya belum terbaca.
  STATUS_LOADING_NOTE,
  // createLoadSequencer: pembuat penomor urut bacaan (supaya bacaan lama tidak menimpa bacaan baru).
  createLoadSequencer,
  // heldApprovalIds: id kartu disetujui yang status agennya belum terbaca (ditahan, belum ditempatkan di tab).
  heldApprovalIds,
  // keepListIfSame: mengembalikan daftar lama bila isinya sama, supaya React tidak menggambar ulang.
  keepListIfSame,
  // nextRefreshDelayMs: menghitung jeda sampai pembacaan berikutnya (15 detik, 5 detik, atau lainnya).
  nextRefreshDelayMs,
  // shouldRefreshOnReturn: memutuskan perlu tidaknya membaca ulang saat pengguna kembali ke tab.
  shouldRefreshOnReturn,
  // statusLoadingCountText: kalimat jumlah kartu yang statusnya sedang dimuat.
  statusLoadingCountText,
// Semua nama di atas adalah fungsi bantu untuk penyegaran berkala, dari src/lib/approvalsRefresh.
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
// NotQueuedRoute: tipe jalur untuk persetujuan yang tidak masuk antrean agen (misalnya LinkedIn atau email langsung).
import type { NotQueuedRoute } from "@/lib/approveOutcome";
// describeApiError = mengubah galat HTTP menjadi pesan Indonesia yang ramah pengguna.
import { describeApiError } from "@/lib/apiErrors";
// ErrorState: komponen tampilan galat beserta tombol Coba lagi.
import { ErrorState } from "@/components/ErrorState";
// Data contoh untuk mode demo (VITE_MOCK_MODE). Tidak dipakai di build produksi.
import { mockApprovals, mockApprovalHistory } from "@/mocks/mockData";
// Ikon dari pustaka lucide-react. `type LucideIcon` hanya tipe (dibuang saat kompilasi).
import {
  // Ikon: perisai centang, jam riwayat, panah kanan, jam, centang bulat.
  ShieldCheck, History, ChevronRight, Clock, CheckCircle2,
  // Ikon: silang bulat, tanda seru bulat, spinner, percikan; `type LucideIcon` = tipe komponen ikon.
  XCircle, AlertCircle, Loader2, Sparkles, type LucideIcon
// Ikon dari pustaka lucide-react; LucideIcon adalah tipenya.
} from "lucide-react";
// loginSearchWithRedirect = menyusun `?redirect=<alamat asal>` agar sesudah login pengguna kembali ke halaman ini.
import { loginSearchWithRedirect } from "@/lib/authRedirect";

/**
 * isMockMode : true bila build dijalankan dengan VITE_MOCK_MODE="true" (mode demo: data contoh, tanpa backend, tanpa
 * wajib login). Dibaca saat dipanggil. Kalau diubah: mengembalikan false di mode demo membuat halaman memanggil backend yang tidak ada.
 */
// Fungsi tanpa parameter. `import.meta.env` = variabel lingkungan yang ditanam Vite saat build (setara env() di Laravel); dibandingkan dengan string "true".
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
// Mendaftarkan rute /approvals. `createFileRoute(path)(opsi)` dipanggil dua tahap: pembuat rute, lalu objek opsinya.
export const Route = createFileRoute("/approvals")({
  // beforeLoad = fungsi async yang jalan sebelum halaman digambar; `location` = alamat yang sedang dibuka.
  beforeLoad: async ({ location }) => {
    // Mode demo tidak butuh login, jadi pemeriksaan sesi dilewati.
    if (isMockMode()) return;
    // Tanya Supabase apakah ada sesi login. Destructuring bersarang mengambil `data.session` langsung.
    const { data: { session } } = await supabase.auth.getSession();
    // Tanpa sesi: lempar redirect ke /login (membawa ?redirect= alamat ini supaya kembali sesudah login).
    if (!session) throw redirect({ to: "/login", search: loginSearchWithRedirect(location) });
  },
  // head = judul tab browser untuk halaman ini.
  head: () => ({ meta: [{ title: "Persetujuan Lamaran — Applify" }] }),
  // REQ-051: ?periksa=<id> membuka layar periksa persetujuan itu (lib/reviewDeepLink.ts).
  validateSearch: validateReviewSearch,
  // component = fungsi penggambar halaman (ApprovalsPage, didefinisikan di bawah).
  component: ApprovalsPage,
});

// ApprovalRequest : bentuk satu baris persetujuan (tabel approval_requests) seperti yang dibaca halaman. Tanda `?` = boleh tidak ada.
interface ApprovalRequest {
  // id: kunci baris di tabel approval_requests.
  id: string;
  // job_title: judul lowongan yang dilamar.
  job_title: string;
  // company: nama perusahaan.
  company: string;
  // platform: sumber lowongan (misalnya linkedin atau jobstreet).
  platform: string;
  // status: status persetujuan (pending, approved, rejected, expired, dan sebagainya).
  status: string;
  // expires_at: batas waktu persetujuan kedaluwarsa (teks tanggal ISO).
  expires_at: string;
  // created_at: kapan persetujuan dibuat.
  created_at: string;
  // reviewed_at: kapan pengguna memeriksa (kosong bila belum).
  reviewed_at?: string;
  // rejection_reason: alasan penolakan bila ditolak.
  rejection_reason?: string;
  // job_id: id lowongan di tabel jobs (boleh null).
  job_id?: string | null;
  // application_id: id lamaran di tabel applications (boleh null).
  application_id?: string | null;
  // cover_letter: isi surat lamaran (boleh null).
  cover_letter?: string | null;
  // resume_url: tautan CV yang dipakai (boleh null).
  resume_url?: string | null;
  /** approval_requests.answers (jsonb); dibersihkan normalizeAnswers() di modal Periksa. */
  answers?: unknown;
}

// StageStyle : pasangan ikon dan kelas warna untuk satu lencana tahap.
type StageStyle = { icon: LucideIcon; text: string };

// Lima kelas warna Tailwind (utility CSS) untuk lencana: kuning (perlu tindakan), hijau (sukses), merah (gagal), abu, biru.
const AMBER = 'bg-amber-100 text-amber-800 border-amber-200';
// Hijau = sukses.
const GREEN = 'bg-green-100 text-green-800 border-green-200';
// Merah = gagal atau ditolak.
const RED = 'bg-red-100 text-red-800 border-red-200';
// Abu-abu = netral atau tidak aktif.
const GRAY = 'bg-gray-100 text-gray-800 border-gray-200';
// Biru = sedang diproses.
const BLUE = 'bg-blue-100 text-blue-800 border-blue-200';

// STAGE_STYLE (di bawah): `Record<ApprovalStage, StageStyle>` memaksa SEMUA tahap di approvalTabs.ts punya gaya; bila tahap
// baru ditambah di sana dan lupa di sini, kompiler TypeScript menolak.
/** Ikon dan warna lencana per tahap (lib/approvalTabs.ts). Labelnya datang dari placement.label. */
const STAGE_STYLE: Record<ApprovalStage, StageStyle> = {
  // review: menunggu pemeriksaan pengguna.
  review:          { icon: Clock,        text: AMBER },
  // checking: status agen belum terbaca.
  checking:        { icon: AlertCircle,  text: GRAY },
  // not_started: agen belum dijalankan.
  not_started:     { icon: Clock,        text: GRAY },
  // fill_yourself: pengguna mengisi sendiri di portal.
  fill_yourself:   { icon: AlertCircle,  text: AMBER },
  // send_by_email: lamaran dikirim lewat email.
  send_by_email:   { icon: AlertCircle,  text: AMBER },
  // processing: agen sedang bekerja (ikon Loader2 berputar, lihat JSX di bawah).
  processing:      { icon: Loader2,      text: BLUE },
  // needs_action: agen butuh tindakan pengguna.
  needs_action:    { icon: AlertCircle,  text: AMBER },
  // filled_not_sent: formulir terisi tetapi belum terkirim.
  filled_not_sent: { icon: AlertCircle,  text: AMBER },
  // unverified: kirim belum terkonfirmasi (perlu dicek pengguna).
  unverified:      { icon: AlertCircle,  text: AMBER },
  // test_mode: mode uji email, tidak mengirim sungguhan.
  test_mode:       { icon: AlertCircle,  text: GRAY },
  // failed_retry: gagal, bisa diulang.
  failed_retry:    { icon: XCircle,      text: RED },
  // sent: sudah terkirim.
  sent:            { icon: CheckCircle2, text: GREEN },
  // rejected: ditolak pengguna.
  rejected:        { icon: XCircle,      text: RED },
  // expired: masa berlaku habis.
  expired:         { icon: AlertCircle,  text: GRAY },
  // replaced: digantikan persetujuan yang lebih baru.
  replaced:        { icon: AlertCircle,  text: GRAY },
  // closed: ditutup pengguna.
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
  // pendingApprovals: daftar persetujuan menunggu dari backend. `useState<Tipe[]>([])` = state bertipe larik, awalnya kosong; setPendingApprovals menggantinya.
  const [pendingApprovals, setPendingApprovals] = useState<ApprovalRequest[]>([]);
  // history: daftar riwayat persetujuan dari backend.
  const [history, setHistory] = useState<ApprovalRequest[]>([]);
  // activeTab: tab yang sedang terbuka, hanya boleh 'pending' atau 'history'.
  const [activeTab, setActiveTab] = useState<'pending' | 'history'>('pending');
  // tabKey: angka yang naik tiap ganti tab, dipakai sebagai `key` supaya animasi geser diputar ulang.
  const [tabKey, setTabKey] = useState(0);
  // direction: arah animasi geser (maju atau mundur).
  const [direction, setDirection] = useState<'next' | 'prev'>('next');
  // loading: true selama pemuatan awal (layar Memuat).
  const [loading, setLoading] = useState(true);
  // loadError: pesan galat pemuatan; string kosong = tidak ada galat.
  const [loadError, setLoadError] = useState("");
  // selectedRequest: persetujuan yang sedang diperiksa di modal (null = tidak ada).
  const [selectedRequest, setSelectedRequest] = useState<ApprovalRequest | null>(null);
  // modalOpen: true bila modal Periksa terbuka.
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
  // handleTabChange: dipanggil tombol tab dengan tab tujuan.
  const handleTabChange = (tab: 'pending' | 'history') => {
    // Posisi tab aktif saat ini di larik tabOrder.
    const currentIndex = tabOrder.indexOf(activeTab);
    // Posisi tab tujuan.
    const newIndex = tabOrder.indexOf(tab);
    // Tab tujuan lebih ke kanan = animasi 'next', selain itu 'prev'.
    setDirection(newIndex > currentIndex ? 'next' : 'prev');
    // Pindahkan tab aktif.
    setActiveTab(tab);
    // Naikkan tabKey. Bentuk fungsi `k => k + 1` memakai nilai terbaru state.
    setTabKey(k => k + 1);
  };

    // Pemuatan awal sekali saat halaman dibuka (array dependensi kosong [] = hanya sekali setelah gambar pertama).
  useEffect(() => {
    // Panggil loadData (didefinisikan di bawah; aman karena efek baru jalan sesudah halaman digambar).
    loadData();
  // Dependensi [] = muat data sekali saat halaman dibuka, seperti query di controller index(). Kalau array dihapus, data dimuat ulang sesudah setiap render tanpa henti.
  }, []);

    // POLLING (penyegaran otomatis), efek di bawah: jeda dan aturannya ada di lib/approvalsRefresh.ts. Variabel ref
    // (awaitingCodeRef, loadingRef) menyimpan nilai terbaru untuk dibaca timer tanpa memicu efek berjalan ulang.
    // Penomor urut bacaan (`loadSeq`) dibuat sekali lewat `useState(createLoadSequencer)` (fungsi pembuat dipanggil sekali).
  // STATUS UAT-024: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat024ApprovalsRefresh.test.ts) | E2E BELUM
  // Halaman disegarkan sendiri: daftar persetujuan dan status agen dibaca ulang bersama (lib/approvalsRefresh.ts), dengan jeda 15 detik,
  // 5 detik saat menunggu kode keamanan, dan 5 detik selama 45 detik sesudah halaman dibuka atau sesudah pengguna bertindak. Tab yang
  // tidak terlihat berhenti, dan kembali ke tab membaca ulang segera. Sebelumnya hanya status agen yang disegarkan, dan hanya bila ada
  // tugas aktif, jadi kartu baru dan kartu yang baru disetujui menunggu muat ulang manual (UAT-024).
  // Ambil semua baris status agen (objek berkunci id) menjadi larik.
  const agentRows = Object.values(emailData.agent);
  // true bila ada agen yang sedang menunggu kode keamanan, karena jeda polling yang dipakai sama dengan CODE_POLL_MS.
  const awaitingCode = pollIntervalMs(agentRows) === CODE_POLL_MS;
  // useRef = kotak nilai yang bisa dibaca timer tanpa memicu gambar ulang.
  const awaitingCodeRef = useRef(false);
  // Salin nilai terbaru ke ref di setiap gambar.
  awaitingCodeRef.current = awaitingCode;
  // Ref status memuat awal, dibaca timer polling.
  const loadingRef = useRef(true);
  // Salin nilai loading terbaru ke ref.
  loadingRef.current = loading;
  // loadSeq: penomor urut bacaan. `useState(createLoadSequencer)` memanggil fungsi pembuat hanya sekali.
  const [loadSeq] = useState(createLoadSequencer);
  // burstUntil: batas waktu (ms) jendela polling rapat; awalnya sekarang ditambah BURST_WINDOW_MS.
  const burstUntil = useRef(Date.now() + BURST_WINDOW_MS);
  // lastRefreshAt: waktu bacaan sukses terakhir (null = belum pernah).
  const lastRefreshAt = useRef<number | null>(null);
  // startBurst: memperpanjang jendela polling rapat.
  const startBurst = () => {
    // Jendela polling rapat dimulai ulang dari sekarang.
    burstUntil.current = Date.now() + BURST_WINDOW_MS;
  };
    // Efek ini memasang timer berantai (setTimeout yang menjadwalkan dirinya lagi), pendengar kembali ke tab, dan fungsi
    // pembersih (return) yang menghentikan semuanya saat halaman ditutup. Di mode demo efek tidak jalan.
  useEffect(() => {
    // Mode demo tidak punya backend, jadi tidak ada polling.
    // Mode demo tidak perlu menyegarkan data.
    if (isMockMode()) return;
    let stopped = false;
    // inFlight: true selama satu pembacaan berjalan, mencegah dua pembacaan bertumpuk.
    let inFlight = false;
    // timer: id setTimeout agar bisa dibatalkan.
    let timer: number | undefined;
        // Satu putaran pembacaan. Dilewati bila sudah berhenti, ada pembacaan lain berjalan (`inFlight`), atau pemuatan awal belum selesai.
    const refresh = async () => {
      // Lewati bila sudah berhenti, ada pembacaan lain berjalan, atau pemuatan awal belum selesai.
      if (stopped || inFlight || loadingRef.current) return;
      // Tandai pembacaan sedang berjalan.
      inFlight = true;
      // Ambil nomor urut; bacaan yang lebih baru akan membuat bacaan ini usang.
      const token = loadSeq.begin();
      // try: galat jaringan atau backend ditangkap di catch di bawah.
      try {
                // Promise.all menjalankan dua panggilan backend BERSAMAAN dan menunggu keduanya selesai (lebih cepat daripada berurutan).
        const [pending, hist] = await Promise.all([
          // Panggilan 1: daftar persetujuan menunggu (GET /api/approvals/pending, lewat src/services/automationApi.ts).
          // Promise.all menjalankan dua permintaan sekaligus dan menunggu keduanya. Permintaan 1: daftar yang menunggu persetujuan.
          automationApi.getPendingApprovals(),
          // Permintaan 2: riwayat persetujuan, dibatasi jumlahnya.
          // Cara lain yang hasilnya sama: dua await berurutan (lebih lambat). Setara Laravel: dua query where status = pending dan where status != pending.
          automationApi.getApprovalHistory({ limit: APPROVAL_HISTORY_LIMIT }),
        ]);
        // Bila sudah berhenti atau ada bacaan lebih baru, buang hasil ini.
        if (stopped || !loadSeq.isCurrent(token)) return;
        // Baca data pelengkap kartu dari Supabase. `as unknown as` memaksa tipe karena bentuk dari backend belum persis sama.
        const data = await loadEmailApplyData(hist as unknown as ApprovalRequest[]);
        // Bacaan yang lebih baru (tindakan pengguna) sudah dimulai: hasil ini lebih lama, jadi dibuang.
        if (stopped || !loadSeq.isCurrent(token)) return;
        // Catat waktu bacaan sukses.
        lastRefreshAt.current = Date.now();
        // Hapus pesan galat lama.
        setLoadError("");
                // keepListIfSame mengembalikan daftar LAMA bila isinya sama, supaya React tidak menggambar ulang kartu tanpa perubahan.
        // Simpan daftar menunggu. `(prev) => ...` memakai nilai lama; hasilnya daftar lama bila isinya sama.
        setPendingApprovals((prev) => keepListIfSame(prev, pending as unknown as ApprovalRequest[]) as ApprovalRequest[]);
        // Sama untuk riwayat.
        setHistory((prev) => keepListIfSame(prev, hist as unknown as ApprovalRequest[]) as ApprovalRequest[]);
        // Simpan data pelengkap kartu.
        // Terapkan data tambahan (status agen, email, Gmail) ke state.
        applyLoadedData(data);
      // Penyegaran latar yang gagal sengaja diam: data lama tetap tampil.
      } catch {
        // Bacaan latar yang gagal tidak mengganggu layar: data terakhir tetap dipakai dan bacaan berikutnya mencoba lagi.
        // Bacaan pertama yang hasilnya sudah dibuang lalu gagal juga tidak boleh menahan kartu di "Memuat status..." selamanya.
        // Hentikan status "memuat" pada agen. Bila `agentLoading` true, salin state dengan agentLoading false; selain itu biarkan.
        setEmailData((d) => (d.agentLoading ? { ...d, agentLoading: false } : d));
      // finally: apa pun hasilnya, buka kunci agar putaran berikutnya boleh jalan.
      } finally {
        // Lepas penanda pembacaan berjalan apa pun hasilnya.
        inFlight = false;
      }
    };
        // Menjadwalkan putaran berikutnya. Hanya membaca bila tab sedang terlihat (`visibilityState`), lalu menjadwalkan lagi.
    // schedule: menjadwalkan satu putaran berikutnya.
    const schedule = () => {
      // window.setTimeout mengembalikan angka id timer. Isinya fungsi async yang jalan sesudah jeda.
      timer = window.setTimeout(async () => {
        // Baca hanya bila tab sedang terlihat.
        if (document.visibilityState === "visible") await refresh();
        // Bila belum berhenti, jadwalkan lagi (timer berantai).
        // Jadwalkan putaran berikutnya selama halaman masih terbuka. Pola ini disebut polling: bertanya ke server berkala, karena tidak memakai websocket.
        if (!stopped) schedule();
      // Jarak waktu lebih pendek saat menunggu kode keamanan atau sesudah ada aksi pengguna.
      }, nextRefreshDelayMs({ awaitingCode: awaitingCodeRef.current, burst: Date.now() < burstUntil.current }));
    };
        // Saat pengguna kembali ke tab atau jendela, baca ulang segera bila bacaan terakhir sudah cukup lama.
    // onReturn: dipanggil saat tab atau jendela kembali aktif.
    const onReturn = () => {
      // Bila tab terlihat dan bacaan terakhir sudah cukup lama, baca ulang segera. `void` = abaikan Promise-nya.
      if (document.visibilityState === "visible" && shouldRefreshOnReturn(lastRefreshAt.current, Date.now())) void refresh();
    };
    // Mulai putaran pertama.
    schedule();
    // Pasang pendengar saat tab berpindah terlihat atau tersembunyi.
    document.addEventListener("visibilitychange", onReturn);
    // Pasang pendengar saat jendela mendapat fokus.
    window.addEventListener("focus", onReturn);
    // Fungsi pembersih: React memanggilnya saat halaman ditutup.
    return () => {
      // Hentikan putaran yang tertunda.
      stopped = true;
      // Batalkan timer yang menunggu.
      window.clearTimeout(timer);
      // Lepas pendengar visibilitychange.
      document.removeEventListener("visibilitychange", onReturn);
      // Lepas pendengar focus.
      // Pembersih: lepas pendengar kejadian saat halaman ditutup, supaya tidak menumpuk.
      window.removeEventListener("focus", onReturn);
    };
  // Dependensi [loadSeq]: objek ini tidak pernah berganti, jadi efek praktis jalan sekali.
  }, [loadSeq]);

  // Sesudah backend menerima kode keamanan: baca status agen sekarang juga, tanpa menunggu putaran berikutnya.
  // handleCodeSent: dipanggil komponen kode keamanan sesudah backend menerima kode.
  const handleCodeSent = () => {
    startBurst();  // percepat penyegaran berkala sebentar, karena status akan segera berubah
    // Mode demo: tidak ada yang dibaca.
    if (isMockMode()) return;
    // Baca ulang status agen sekarang. `.catch(() => {})` mengabaikan galat karena polling berikutnya mencoba lagi.
    loadEmailApplyData(history).then(applyLoadedData).catch(() => {});
  };

  // UAT-048: sesudah tombol Hubungkan ulang ekstensi berhasil, baca status tugas sekarang juga (alasan menunggu hilang dari kartu).
  // handleExtensionReconnected: dipanggil sesudah ekstensi berhasil terhubung ulang.
  const handleExtensionReconnected = () => {
    startBurst();
    if (isMockMode()) return;
    loadEmailApplyData(history).then(applyLoadedData).catch(() => {});
  };

  // Sesudah pengguna menjawab pertanyaan agen dan backend menerima tugas ulang: tandai tugasnya menunggu
  // (supaya status berubah dan polling jalan), lalu baca status sebenarnya dari database.
  // handleAgentRerun: dipanggil sesudah pengguna menjawab dan tugas diulang; `approvalId` = persetujuan yang dikerjakan ulang.
  const handleAgentRerun = (approvalId: string) => {
    startBurst();  // percepat penyegaran berkala sebentar, karena status akan segera berubah
    // queue_created_at null: awal tugas baru belum terbaca, jadi log lama tidak dianggap lebih baru dan formulir pertanyaan tetap tersembunyi.
    // Ubah baris agen persetujuan itu menjadi pending dan kosongkan galat serta penanda waktu. Spread `...d` menyalin state lama, hanya `agent` yang diganti.
    setEmailData((d) => ({ ...d, agent: { ...d.agent, [approvalId]: { ...d.agent[approvalId], status: 'pending', error_message: null, queue_created_at: null, heartbeat_at: null, queue_updated_at: null } } }));
  };

  // Sesudah pengguna mengizinkan Ekstensi Browser dan backend mengantre tugasnya: tandai menunggu ekstensi (status berubah,
  // polling jalan), lalu baca status sebenarnya dari database.
  // handleConsentGranted: dipanggil sesudah izin ekstensi diberikan dan backend mengantre tugas.
  const handleConsentGranted = (approvalId: string) => {
    startBurst();  // percepat penyegaran berkala sebentar, karena status akan segera berubah
    // Hapus id dari daftar persetujuan yang masih menunggu izin.
    setConsentIds((ids) => {
      // Bila id tidak ada di Set, kembalikan Set yang sama (React tidak menggambar ulang).
      if (!ids.has(approvalId)) return ids;
      // Salin Set (jangan ubah objek lama).
      const next = new Set(ids);
      // Buang id.
      next.delete(approvalId);
      // Kembalikan Set baru.
      return next;
    });
    // Tandai tugas menunggu ekstensi: jenis tugas extension_apply, status pending.
    setEmailData((d) => ({ ...d, agent: { ...d.agent, [approvalId]: { status: 'pending', job_type: 'extension_apply', error_message: null, fields_filled: null } } }));
    // Mode demo: berhenti di sini.
    if (isMockMode()) return;
    // Baca status sebenarnya dari database.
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
    // Hapus pesan galat lama sebelum memuat.
    setLoadError("");
    // STATUS UAT-024: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat024ApprovalsRefresh.test.ts) | E2E BELUM
    // Bacaan ini yang terbaru: bacaan latar yang masih berjalan dibuang hasilnya (lib/approvalsRefresh.ts), dan sebaliknya.
    const token = loadSeq.begin();
    // try: galat saat memanggil backend ditangkap di catch di bawah.
    try {
      // Mode demo: pakai data contoh, tanpa backend.
      if (isMockMode()) {
        // Isi daftar menunggu dengan data contoh.
        setPendingApprovals(mockApprovals as unknown as ApprovalRequest[]);
        // Isi riwayat dengan data contoh.
        setHistory(mockApprovalHistory as unknown as ApprovalRequest[]);
        // Isi data pelengkap kartu untuk riwayat contoh.
        loadEmailApplyData(mockApprovalHistory as unknown as ApprovalRequest[]).then(applyLoadedData).catch(() => {});
        // Matikan layar Memuat.
        setLoading(false);
        // Berhenti di sini, jangan lanjut ke panggilan backend.
        return;
      }
            // Dua panggilan HTTP paralel. `limit` membatasi jumlah baris riwayat (APPROVAL_HISTORY_LIMIT).
      const [pending, hist] = await Promise.all([
        // Panggilan 1: persetujuan menunggu dari backend.
        // Ambil yang menunggu persetujuan.
        automationApi.getPendingApprovals(),
        automationApi.getApprovalHistory({ limit: APPROVAL_HISTORY_LIMIT }),
      ]);
      // Bacaan yang lebih baru sudah dimulai (bacaan latar atau tindakan pengguna): hasil ini lebih lama.
      // Bila ada bacaan lebih baru, buang hasil ini.
      if (!loadSeq.isCurrent(token)) return;
      // Simpan daftar menunggu.
      setPendingApprovals(pending as unknown as ApprovalRequest[]);
      // Simpan riwayat.
      setHistory(hist as unknown as ApprovalRequest[]);
      // Catat waktu bacaan sukses.
      lastRefreshAt.current = Date.now();
      // Best effort: without it the email action just stays disabled with an explanation.
      loadEmailApplyData(hist as unknown as ApprovalRequest[]).then((data) => {
        // Simpan data pelengkap hanya bila bacaan ini masih yang terbaru.
        // Terapkan hanya bila ini masih pemuatan terbaru.
        if (loadSeq.isCurrent(token)) applyLoadedData(data);
      // Data tambahan gagal dimuat: daftar utama tetap tampil.
      }).catch((err) => {
        // Data lama tetap dipakai: layar kosong lebih menyesatkan daripada status yang sedikit tertinggal.
        // Catat peringatan di console developer; halaman tetap jalan.
        console.warn('[approvals] email action data unavailable:', err);
        // STATUS UAT-055: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat055ElevenLabsCard.test.ts) | E2E BELUM
        // Bacaan pertama gagal: kartu berhenti berlabel "Memuat status..." dan jujur berkata "Status belum terbaca".
        // Hentikan status memuat pada kartu agen.
        setEmailData((d) => (d.agentLoading ? { ...d, agentLoading: false } : d));
      });
    // Galat memuat daftar utama.
    } catch (error) {
      // Bacaan yang sudah dikalahkan bacaan lebih baru tidak boleh mengosongkan daftar atau menampilkan galat.
      if (!loadSeq.isCurrent(token)) return;
      // Tanpa data contoh: galat ditampilkan di halaman dengan tombol "Coba lagi".
      // Kosongkan daftar menunggu.
      setPendingApprovals([]);
      // Kosongkan riwayat.
      setHistory([]);
      // Simpan pesan galat ramah pengguna (describeApiError mengubah galat HTTP menjadi kalimat Indonesia).
      setLoadError(describeApiError(error, 'Daftar persetujuan belum bisa dimuat.'));
    // finally: matikan layar memuat.
    } finally {
      // Hanya bacaan terbaru yang mengakhiri layar "Memuat". Bacaan yang dikalahkan (misalnya pemuatan ganda saat pengembangan)
      // membiarkan layar tetap memuat, supaya tautan periksa (?periksa=) tidak dibaca dari daftar yang masih kosong.
      // Akhiri layar Memuat hanya bila ini bacaan terbaru.
      if (loadSeq.isCurrent(token)) setLoading(false);
    }
  };

    // handleReview : membuka layar Periksa untuk satu persetujuan.
  // handleReview: dipanggil tombol Periksa pada satu kartu.
  const handleReview = (request: ApprovalRequest) => {
    // Simpan persetujuan yang dipilih.
    setSelectedRequest(request);
    // Buka modal Periksa.
    setModalOpen(true);
  };

    // DEEP LINK ?periksa=<id> (di bawah): efek ini berjalan setiap `reviewSearch.periksa`, `loading`, atau `pendingApprovals`
    // berubah. Setelah daftar termuat ia mencari persetujuannya (findReviewTarget), membuka layar Periksa, lalu mengganti
    // alamat menjadi /approvals polos. Penjaga `deepLinkHandled` (useRef) membuat ini hanya jalan sekali.
  // STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/reviewDeepLink.test.ts, e2e approvals-deeplink.spec) | E2E BELUM
  // Dari tombol "Periksa sekarang" di modal Lamar: buka layar periksa sekali sesudah daftar termuat, lalu bersihkan alamat.
  // Ambil query string yang sudah disaring (`{ periksa?: string }`) dari rute ini.
  const reviewSearch = Route.useSearch();
  // navigate = fungsi untuk berpindah halaman lewat kode.
  const navigate = useNavigate();
  // deepLinkHandled: penanda bahwa ?periksa= sudah diproses (useRef agar tidak memicu gambar ulang).
  const deepLinkHandled = useRef(false);
  // useEffect dengan dependensi [reviewSearch.periksa, loading, pendingApprovals]: jalan ulang bila salah satunya berubah.
  useEffect(() => {
    // Lewati bila tidak ada ?periksa=, daftar masih dimuat, atau sudah diproses.
    if (!reviewSearch.periksa || loading || deepLinkHandled.current) return;
    // Tandai sudah diproses supaya hanya jalan sekali.
    deepLinkHandled.current = true;
    // Cari persetujuan yang id-nya sama dengan ?periksa= di daftar menunggu.
    const target = findReviewTarget(pendingApprovals, reviewSearch.periksa);
    // Bila ketemu, buka layar Periksa.
    if (target) handleReview(target);
    // Ganti alamat menjadi /approvals polos. `replace: true` menimpa entri riwayat browser sehingga tombol Back tidak kembali ke ?periksa=.
    navigate({ to: "/approvals", search: {}, replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewSearch.periksa, loading, pendingApprovals]);

    // handleApproved : dipanggil modal sesudah Setujui berhasil. Memulai "burst" (polling rapat 45 detik), menutup modal, mencatat
    // kasus khusus (izin ekstensi atau tidak diantre), lalu memuat ulang daftar.
  // handleApproved: dipanggil modal sesudah Setujui berhasil. `result?` boleh tidak ada; `consentRequired` dan `notQueued` memberi tahu kasus khusus.
  const handleApproved = (result?: { consentRequired: boolean; notQueued?: NotQueuedRoute | null }) => {
    startBurst();  // percepat penyegaran berkala sebentar, karena status akan segera berubah
    // Simpan id persetujuan yang baru disetujui (`?.` aman bila tidak ada yang dipilih).
    const approvedId = selectedRequest?.id;
    // Tutup modal.
    setModalOpen(false);
    // Kosongkan pilihan.
    setSelectedRequest(null);
    // Jawaban lama backend (extension_consent_required): lamaran belum diantre, jadi kartunya tetap di tab Menunggu dan
    // menawarkan "Lanjutkan di ekstensi". Backend sekarang mengantre sendiri sesudah Setujui, jadi cabang ini jarang jalan.
    // Bila backend meminta izin ekstensi dan id ada:
    if (result?.consentRequired && approvedId) {
      // Catat id di Set, hasilnya Set baru (`new Set(ids).add(id)`).
      setConsentIds((ids) => new Set(ids).add(approvedId));
    }
    // Bila lamaran tidak masuk antrean agen dan id ada:
    if (result?.notQueued && approvedId) {
      // Ambil jalurnya.
      const route = result.notQueued;
      // Catat jalur untuk id itu di Map baru.
      setNotQueuedIds((m) => new Map(m).set(approvedId, route));
    }
    loadData(); // the modal already confirmed the approval with a toast
  };

    // handleOutcomeChanged (di bawah): dipanggil kartu sesudah pengguna memilih hasil ("sudah terkirim", "tutup", "ulangi", ...).
  // Sesudah tindakan di kartu (lib/outcomeActions.ts): backend sudah menulis, jadi baca ulang daftarnya.
  // handleOutcomeChanged: dipanggil kartu sesudah pengguna memilih hasil; `change` = jenis hasil (rerun, continue_extension, retry_fresh, dan sebagainya).
  const handleOutcomeChanged = async (approvalId: string, change: OutcomeChange) => {
    startBurst();  // percepat penyegaran berkala sebentar, karena status akan segera berubah
    // Hasil "rerun": tandai tugas agen menunggu lagi.
    if (change === "rerun") handleAgentRerun(approvalId);
    // Hasil "continue_extension": tandai menunggu ekstensi.
    if (change === "continue_extension") handleConsentGranted(approvalId);
    // "Belum terkirim, ulangi" membuat persetujuan baru di tab Menunggu: tunjukkan langsung.
    if (change === "retry_fresh") handleTabChange("pending");
    // STATUS UAT-012: SELESAI | unit+integrasi LOLOS (tests/outcomeLocal.test.ts) | E2E LOLOS 2026-12-03 oleh Claude (kartu Supabase pindah ke Riwayat begitu server menjawab, bukti vault 51) | BEKU: jangan ubah
    // Sudah terkirim / Tutup: kartu langsung pindah ke Riwayat tanpa menunggu data log yang lambat (UAT-012).
    setEmailData((d) => applyOutcomeLocally(d, approvalId, change));
    // Baca ulang daftar tanpa layar Memuat (quiet).
    await loadData({ quiet: true });
  };

    // handleAnswersChanged (di bawah): memperbarui jawaban pada daftar dan pada persetujuan yang sedang dibuka tanpa
    // mengubah objek lama (`map` dan spread `{ ...r, answers }` membuat objek baru, jadi React mendeteksi perubahan).
  // STATUS UAT-062: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-04 oleh Claude (kartu persetujuan Manatal Team Online IT Tester (Yogyakarta), jawaban disunting lalu terkirim, persetujuan cd5d59ff, bukti vault 51) | BEKU: jangan ubah
  // Sesudah satu jawaban formulir disunting: daftar dan persetujuan yang sedang dibuka memakai jawaban terbaru, jadi membuka
  // Periksa lagi menampilkan teks yang tersimpan, bukan salinan lama.
  // handleAnswersChanged: dipanggil sesudah satu jawaban disunting; `answers` bertipe unknown karena bentuknya divalidasi di modal.
  const handleAnswersChanged = (approvalId: string, answers: unknown) => {
    // Ganti jawaban pada persetujuan di daftar menunggu. `map` membuat larik baru; `{ ...r, answers }` objek baru dengan jawaban baru.
    setPendingApprovals((list) => list.map((r) => (r.id === approvalId ? { ...r, answers } : r)));
    // Sama untuk persetujuan yang sedang dibuka di modal (null tetap null).
    setSelectedRequest((r) => (r && r.id === approvalId ? { ...r, answers } : r));
  };

    // handleRejected : modal menolak persetujuan; tutup modal dan muat ulang.
  // handleRejected: dipanggil modal sesudah Tolak berhasil.
  const handleRejected = () => {
    // Tutup modal.
    setModalOpen(false);
    // Kosongkan pilihan.
    setSelectedRequest(null);
    // Muat ulang daftar.
    loadData();
  };

    // Layar pemuatan awal: spinner dan teks, tanpa daftar.
  if (loading) {
    // Layar memuat: spinner dan teks di dalam kerangka halaman.
    return (
      // AppShell = kerangka aplikasi (menu samping dan kepala).
      <AppShell>
        {/* Wadah tengah layar; role status dan aria-live memberi tahu pembaca layar bahwa halaman sedang memuat. */}
        <div className="flex items-center justify-center h-[60vh]" role="status" aria-live="polite">
          {/* Ikon spinner berputar (animate-spin), disembunyikan dari pembaca layar. */}
          <Loader2 className="h-8 w-8 animate-spin text-[#0A5BE0]" aria-hidden="true" />
          {/* Teks "Memuat daftar persetujuan...". */}
          <span className="ml-3 text-muted-foreground">Memuat daftar persetujuan...</span>
        </div>
      </AppShell>
    );
  }

    // Layar galat pemuatan: pesan dan tombol Coba lagi (ErrorState memanggil loadData).
  if (loadError) {
    // Layar galat: kerangka halaman dengan judul dan komponen galat.
    return (
      // AppShell = kerangka halaman dengan menu navigasi.
      <AppShell>
        {/* Kepala halaman. */}
        <header className="mb-6">
          {/* Judul halaman. */}
          <h1 className="text-2xl md:text-3xl font-bold">Persetujuan Lamaran</h1>
        </header>
        {/* ErrorState menampilkan pesan galat; onRetry memanggil loadData lagi. */}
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
  // Gabungan semua persetujuan: menunggu lalu riwayat (spread `...` menyalin isi larik).
  const allApprovals = [...pendingApprovals, ...history];
  // Id kartu yang ditahan karena status agennya belum terbaca.
  const heldIds = heldApprovalIds(allApprovals, emailData);
  // Bagi daftar (tanpa kartu yang ditahan) ke tab Menunggu dan Riwayat. `filter` membuang id yang ada di heldIds.
  const tabs = splitApprovalTabs(allApprovals.filter((a) => !heldIds.has(a.id)), (a) =>
    // Konteks penempatan tiap kartu: apakah butuh izin ekstensi dan apakah tidak diantre.
    placementContextFromData(emailData, a.id, { consentRequired: consentIds.has(a.id), notQueued: notQueuedIds.get(a.id) }),
  );
  // Daftar yang digambar di tab aktif.
  const displayApprovals = activeTab === 'pending' ? tabs.pending : tabs.history;
  // Rincian angka tab Menunggu (jumlah review dan inProgress).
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
    // Seluruh halaman dibungkus kerangka AppShell.
    <AppShell>
      {/* Kepala halaman. */}
      <header className="mb-6">
        {/* Judul halaman. */}
        <h1 className="text-2xl md:text-3xl font-bold">Persetujuan Lamaran</h1>
        {/* Kalimat penjelas: tidak ada lamaran terkirim sebelum disetujui. */}
        <p className="text-muted-foreground text-sm mt-1">
          {/* Janji utama halaman: tidak ada pengiriman tanpa persetujuan (gerbang human-in-the-loop). Penjagaan sebenarnya ada di backend dan database, bukan hanya di tampilan ini. */}
          Periksa draf lamaran yang disiapkan AI. Tidak ada lamaran yang dikirim sebelum kamu menyetujuinya di sini.
        </p>
      </header>

      {/* Tabs */}
      {/* Baris tombol tab. */}
      <div className="flex gap-2 mb-6">
        {/* Larik dua objek tab; `.map` menggambar satu tombol per tab. `as const` mengunci tipe teks kuncinya. */}
        {[
          // Tab Menunggu: ikon perisai, hitungan (tanda "…" bila ada kartu yang ditahan).
          { key: 'pending' as const, label: 'Menunggu', icon: ShieldCheck, count: heldIds.size > 0 ? '…' : tabs.pending.length },
          // Tab Riwayat: ikon riwayat dan hitungannya.
          { key: 'history' as const, label: 'Riwayat', icon: History, count: heldIds.size > 0 ? '…' : tabs.history.length },
        // map menggambar satu tombol per tab.
        ].map((tab) => {
          // Ambil komponen ikon dari objek tab (huruf besar wajib agar JSX mengenalinya sebagai komponen).
          const Icon = tab.icon;
          // true bila tab ini yang sedang aktif.
          const isActive = activeTab === tab.key;
          // Gambar satu tombol tab.
          return (
            // Tombol tab: onClick memanggil handleTabChange(tab.key); kelas warnanya berubah menurut isActive.
            // key unik per tab.
            // onClick: Klik mengganti tab aktif.
            // className: Awal kelas tampilan.
            <button
              key={tab.key}
              onClick={() => handleTabChange(tab.key)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 ${
                // Bila tab ini aktif:
                isActive
                  // biru.
                  ? 'bg-[#0A5BE0] text-white shadow-lg shadow-[#0A5BE0]/20'
                  // Bila tidak: abu-abu.
                  : 'bg-black/[4%] text-muted-foreground border-2 border-black/[8%] hover:bg-black/[7%]'
              // Akhir template string.
              }`}
            >
              {/* Ikon tab. */}
              <Icon className="h-4 w-4" />
              {/* Nama tab. */}
              {tab.label}
              {/* Lencana angka di samping nama tab; warnanya berubah menurut isActive. */}
              <span className={`text-xs px-1.5 py-0.5 rounded-full ${isActive ? 'bg-white/20' : 'bg-black/[6%]'}`}>
                {/* Jumlah item pada tab itu. */}
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Rincian tab Menunggu: angka yang sama dengan hitungan di Beranda, ditambah yang sudah disetujui tetapi belum selesai */}
      {heldIds.size > 0 && (
        // Baris "Memuat status..." bagi kartu yang ditahan; role status memberi tahu pembaca layar.
        <div role="status" aria-live="polite" data-testid="approvals-status-loading" className="mb-4 flex items-center gap-2 rounded-xl border-2 border-black/[8%] bg-white px-3 py-2.5 text-xs text-muted-foreground">
          {/* Spinner kecil. */}
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0A5BE0]" aria-hidden="true" />
          {/* Teks catatan memuat. */}
          <span className="font-medium text-foreground">{STATUS_LOADING_NOTE}</span>
          {/* Teks jumlah kartu yang sedang dimuat. */}
          <span>{statusLoadingCountText(heldIds.size)}</span>
        </div>
      )}

      {/* Tampil di tab Menunggu bila ada kartu dan tidak ada yang ditahan. */}
      {activeTab === 'pending' && pendingParts.total > 0 && heldIds.size === 0 && (
        // Paragraf rincian jumlah.
        <p data-testid="pending-breakdown" className="mb-4 text-xs text-muted-foreground">
          {/* Jumlah kartu yang menunggu keputusan pengguna. */}
          {pendingParts.review} menunggu keputusanmu
          {/* Tambahan: jumlah yang sudah disetujui tetapi belum selesai, bila ada (template literal dengan ${...}). */}
          {pendingParts.inProgress > 0 ? `, ${pendingParts.inProgress} sudah disetujui tetapi belum selesai (diproses agen atau butuh tindakanmu).` : '.'}
          {/* Catatan bahwa yang masa berlakunya habis ada di Riwayat. `{' '}` = spasi eksplisit di JSX. */}
          {' '}Yang masa berlakunya habis ada di tab Riwayat.
        </p>
      )}

      {/* Content */}
      {/* Wadah isi daftar. `key={tabKey}` membuat React menggambar ulang bagian ini tiap ganti tab, sehingga animasi geser berputar ulang. */}
      <div key={tabKey} className={direction === 'next' ? 'animate-slide-right' : 'animate-slide-left'}>
      {/* Tiga cabang: kosong tetapi ada kartu ditahan = tidak menampilkan apa pun; kosong = layar kosong; selain itu daftar kartu. */}
      {displayApprovals.length === 0 && heldIds.size > 0 ? null : displayApprovals.length === 0 ? (
        // Kotak layar kosong (garis putus-putus).
        <div className="text-center py-16 rounded-2xl border-2 border-dashed border-black/[8%]">
          {/* Di tab Menunggu: pilih teks kosong lewat fungsi yang langsung dipanggil (IIFE); di tab Riwayat: teks "Belum ada riwayat". */}
          {activeTab === 'pending' ? (() => {
            // Belum pernah ada persetujuan: bukan "semua sudah diperiksa", karena belum ada yang diperiksa.
            // empty = judul dan isi layar kosong, tergantung sudah pernah ada riwayat atau belum.
            const empty = pendingEmptyState(tabs.history.length);
            // Kembalikan fragmen JSX.
            return (
              // Fragmen `<>` = pembungkus tanpa elemen HTML tambahan.
              <>
                {/* Lingkaran ikon; warna hijau bila semua sudah diperiksa. */}
                <div className={`h-12 w-12 rounded-full grid place-items-center mx-auto mb-4 ${empty.kind === 'all_checked' ? 'bg-green-100' : 'bg-black/[5%]'}`}>
                  {/* Pilih ikon: centang bila semua sudah diperiksa, perisai bila belum pernah ada persetujuan. */}
                  {empty.kind === 'all_checked'
                    // Ikon centang hijau.
                    ? <CheckCircle2 className="h-6 w-6 text-green-500" />
                    // Ikon perisai abu-abu.
                    : <ShieldCheck className="h-6 w-6 text-muted-foreground" />}
                </div>
                {/* Judul layar kosong. */}
                <h3 className="text-lg font-semibold mb-2" data-testid="pending-empty-title">{empty.title}</h3>
                {/* Isi penjelasan layar kosong. */}
                <p className="text-sm text-muted-foreground max-w-md mx-auto">{empty.body}</p>
                {/* Tautan ke /jobs (halaman cari lowongan). */}
                {/* Ajakan menuju halaman Lowongan saat belum ada yang perlu disetujui. */}
                <Link to="/jobs" className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-[#0A5BE0] px-5 text-sm font-semibold text-white hover:bg-[#0256d3] transition">Cari lowongan</Link>
              </>
            );
          // Cabang berikutnya bila tab bukan "menunggu" kosong.
          })() : (
            // Layar kosong tab Riwayat.
            <>
              {/* Lingkaran ikon. */}
              <div className="h-12 w-12 rounded-full bg-black/[5%] grid place-items-center mx-auto mb-4">
                {/* Ikon riwayat. */}
                <History className="h-6 w-6 text-muted-foreground" />
              </div>
              {/* Judul "Belum ada riwayat". */}
              <h3 className="text-lg font-semibold mb-2">Belum ada riwayat</h3>
              {/* Penjelasan layar kosong Riwayat. */}
              <p className="text-sm text-muted-foreground">
                {/* Penjelasan isi tab Riwayat saat masih kosong. */}
                Lamaran yang sudah terkirim, kamu tolak, kamu tutup, atau kedaluwarsa akan muncul di sini.
              </p>
            </>
          )}
        </div>
      // Bila daftar tidak kosong: gambar kartunya.
      ) : (
        // Daftar kartu persetujuan dengan jarak antarkartu.
        <div className="space-y-3">
          {/* `.map` menggambar satu kartu per persetujuan. `{ item: request, placement }` = destructuring dengan ganti nama; `i` = nomor urut untuk jeda animasi. */}
          {displayApprovals.map(({ item: request, placement }, i) => {
                        // Per kartu: `placement` (dari splitApprovalTabs) berisi tahap, label, dan tab; boolean di bawah menentukan komponen mana yang tampil.
            // config: ikon dan kelas warna lencana untuk tahap kartu ini.
            const config = STAGE_STYLE[placement.stage];
            // Komponen ikon lencana.
            const StatusIcon = config.icon;
            // true bila persetujuan sudah disetujui.
            const approved = request.status === 'approved';
            // Masa berlaku habis: tanpa pertanyaan, unggahan, kode, atau tombol lanjut. Hanya penjelasan dan ajukan lagi.
            // STATUS UAT-016: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat016UnverifiedCards.test.ts) | E2E BELUM
            // Kecuali kirim belum terkonfirmasi yang sudah lama: hasilnya tidak pasti, jadi kartu tetap berbicara soal itu
            // (bukan "agen tidak mengirim apa pun" dan bukan ajak ajukan lagi) dengan tiga tindakannya.
            const agedUnverified = approved && isAgedUnverified(placement, emailData.agent[request.id]);
            // expired: kartu disetujui yang masa berlakunya habis dan bukan "kirim belum terkonfirmasi lama".
            const expired = approved && placement.stage === 'expired' && !agedUnverified;
            // Sudah tercatat terkirim: percobaan agen yang lebih lama tidak boleh lagi meminta jawaban, kode, atau langkah.
            const isSent = placement.stage === 'sent';
            // Bacaan status agen yang pertama masih berjalan: kartu disetujui menunggu, tanpa tombol dan tanpa ringkasan agen (UAT-055).
            const statusLoading = approved && placement.stage === 'checking' && emailData.agentLoading === true && !emailData.agent[request.id];
            // sentVia: jalur pengiriman yang dipakai (manual, email, atau agen) bila kartu sudah terkirim.
            const sentVia = isSent
              // Cabang dalam: manual bila ada di himpunan manual; email bila aksi terkirimnya email_apply; selain itu agen.
              ? (emailData.manual.has(request.id) ? 'manual' as const : emailData.sentAction[request.id] === 'email_apply' ? 'email' as const : 'agent' as const)
              // Tentukan lamaran terkirim lewat jalur apa: ditandai manual, lewat email, atau oleh agen.
              : null;
            // Gambar satu kartu.
            return (
              // Kartu satu persetujuan. `key={request.id}` agar React melacak kartu; `style` memberi animasi muncul bertahap (jeda i * 0.05 detik).
              // key unik per kartu.
              // className: Kelas tampilan kartu.
              // style: Animasi muncul bertahap: kartu ke-i ditunda i kali 0,05 detik.
              <div
                key={request.id}
                className="rounded-2xl border-2 border-[#999999] bg-white p-4 hover:border-[#0A5BE0]/40 hover:shadow-md transition-all duration-200 group"
                style={{ animation: `fadeInUp 0.35s ease-out ${i * 0.05}s both` }}
              >
                {/* Baris atas kartu: kolom kiri berisi info, kolom kanan tombol Periksa. */}
                <div className="flex items-start justify-between gap-4">
                  {/* Kolom kiri. */}
                  <div className="flex-1 min-w-0">
                    {/* Baris judul dan lencana. */}
                    <div className="flex items-center gap-2 flex-wrap">
                      {/* Judul lowongan. */}
                      <h3 className="text-sm font-bold truncate">{request.job_title}</h3>
                      {/* Lencana tahap; warna dari config.text. */}
                      <span className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-medium border ${config.text}`}>
                        {/* Ikon tahap; berputar bila tahap "processing". */}
                        <StatusIcon className={`h-3 w-3${placement.stage === 'processing' ? ' animate-spin' : ''}`} aria-hidden="true" />
                        {/* Label tahap, misalnya "Menunggu persetujuan". */}
                        {placement.label}
                      </span>
                      {/* Lencana platform. */}
                      <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-black/[4%] text-muted-foreground border-2 border-black/[6%]">
                        {/* Ikon percikan. */}
                        <Sparkles className="h-3 w-3" />
                        {/* Nama platform yang ramah dibaca. */}
                        {platformLabel(request.platform)}
                      </span>
                    </div>
                    {/* Nama perusahaan. */}
                    <p className="text-xs text-muted-foreground mt-1">{request.company}</p>
                    {/* Baris keterangan waktu. */}
                    <div className="flex items-center gap-3 mt-2 text-xs text-muted-foreground flex-wrap">
                      {/* Catatan sisa masa berlaku, hanya di tab Menunggu atau tahap kedaluwarsa dan bila ada catatannya. */}
                      {(placement.tab === 'pending' || placement.stage === 'expired') && approvalExpiryNote(request.expires_at) && (
                        // Wadah catatan masa berlaku.
                        <span className="inline-flex items-center gap-1" data-testid="approval-expiry-note">
                          {/* Ikon jam. */}
                          <Clock className="h-3 w-3" />
                          {/* Teks catatan masa berlaku. */}
                          {approvalExpiryNote(request.expires_at)}
                        </span>
                      )}
                      {/* Tanggal peninjauan, hanya di tab Riwayat dan bila ada reviewed_at. */}
                      {placement.tab === 'history' && request.reviewed_at && (
                        // Wadah tanggal peninjauan.
                        <span className="inline-flex items-center gap-1">
                          {/* Ikon jam. */}
                          <Clock className="h-3 w-3" />
                          {/* Teks tanggal dalam format Indonesia (id-ID). */}
                          Ditinjau {new Date(request.reviewed_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </span>
                      )}
                      {/* Wadah tanggal dibuat. */}
                      <span className="inline-flex items-center gap-1">
                        {/* Ikon riwayat. */}
                        <History className="h-3 w-3" />
                        {/* Teks tanggal dibuat. */}
                        Dibuat {new Date(request.created_at).toLocaleDateString('id-ID')}
                      </span>
                    </div>
                    {/* Alasan penolakan, hanya bila ada. */}
                    {request.rejection_reason && (
                      // Kotak merah muda alasan penolakan.
                      <p className="mt-2 text-xs text-red-600 bg-red-50 p-2 rounded-lg border-2 border-red-100">
                        {/* Teks alasan. */}
                        Alasan: {request.rejection_reason}
                      </p>
                    )}
                    {/* Status agen, hanya untuk persetujuan yang sudah disetujui. */}
                    {approved && (
                      <AgentApplyStatus row={emailData.agent[request.id]} jobUrl={emailData.jobUrls[request.id]} agentKnown={emailData.agentKnown} agentLoading={statusLoading} notQueued={notQueuedFor(request.id)} expired={expired} sentVia={sentVia} onExtensionReconnected={handleExtensionReconnected} />
                    )}
                    {/* Kotak kode keamanan: hanya bila disetujui, belum kedaluwarsa, dan belum terkirim. */}
                    {approved && !expired && !isSent && (
                      <AgentSecurityCode approvalId={request.id} row={emailData.agent[request.id]} onRerun={handleAgentRerun} onCodeSent={handleCodeSent} />
                    )}
                    {/* Pertanyaan agen: syaratnya sama dengan kotak kode keamanan. */}
                    {approved && !expired && !isSent && (
                      <AgentQuestions approvalId={request.id} row={emailData.agent[request.id]} onRerun={handleAgentRerun} />
                    )}
                    {/* STATUS UAT-055: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat055ElevenLabsCard.test.ts) | E2E BELUM */}
                    {/* Ringkasan jalan agen baru tampil sesudah status agen terbaca (bukan saat memuat atau gagal baca), dan dicek terhadap log isian ekstensi (kolom wajib kosong mengalahkan "sudah lengkap"). */}
                    {approved && !expired && !isSent && placement.stage !== 'checking' && <AgentRunCard approvalId={request.id} formFacts={emailData.agent[request.id] ?? null} />}
                    {/* Kirim manual: syaratnya sama. */}
                    {/* approvalId: id persetujuan. */}
                    {/* row: Data percobaan agen. */}
                    {/* jobUrl: Tautan lowongan. */}
                    {/* coverLetter: Cover letter yang disetujui, untuk disalin. */}
                    {/* onRerun: Dipanggil bila pengguna menjalankan agen lagi. */}
                    {approved && !expired && !isSent && (
                      <AgentManualSubmit
                        approvalId={request.id}
                        row={emailData.agent[request.id]}
                        jobUrl={emailData.jobUrls[request.id]}
                        coverLetter={request.cover_letter ?? null}
                        onRerun={handleAgentRerun}
                      />
                    )}
                    {/* Banner klaim terkunci, hanya bila disetujui. */}
                    {approved && (
                      // LockedClaimBanner; onResolved membaca ulang daftar diam-diam.
                      <LockedClaimBanner approvalId={request.id} row={emailData.agent[request.id]} onResolved={() => loadData({ quiet: true })} />
                    )}
                    {/* Tombol hasil akhir, disembunyikan selama status masih dimuat. */}
                    {/* approvalId: id persetujuan. */}
                    {/* stage: Tahap kartu menentukan tombol yang ditawarkan. */}
                    {/* approvalStatus: Status persetujuan. */}
                    {/* row: Data percobaan agen. */}
                    {/* jobUrl: Tautan lowongan. */}
                    {/* platform: Nama portal. */}
                    {/* onChanged: Dipanggil sesudah pengguna menandai hasil. */}
                    {/* onShowPending: Pindah ke tab Menunggu. */}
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
                    {/* Panel email: IIFE (fungsi yang langsung dipanggil) supaya bisa menghitung variabel lokal sebelum JSX. */}
                    {approved && (() => {
                      // Baris agen untuk persetujuan ini.
                      const agentRow = emailData.agent[request.id];
                      // blockedByAgent: alasan agen memblokir jalur email (tugas terkunci atau kirim belum terkonfirmasi).
                      const blockedByAgent =
                        // Bila klaim tugas terkunci macet:
                        agentRow?.claim_state === 'locked_stuck'
                          // alasannya "locked_stuck".
                          ? 'locked_stuck' as const
                          // Kalau bukan, bila log status atau kirim diblokir karena percobaan sebelumnya belum terkonfirmasi:
                          : agentRow?.log_status === 'submit_unverified' || agentRow?.submit_blocked === 'prior_unverified'
                            // alasannya "submit_unverified".
                            ? 'submit_unverified' as const
                            // selain itu tidak ada blokir (null).
                            : null;
                      // Kembalikan panel email.
                      return (
                        // EmailApplyPanel: kirim lamaran lewat email; props memberi data Gmail, lowongan, saran, mode uji, dan alasan blokir.
                        // approval: Data persetujuan.
                        // gmailConnected: Apakah Gmail sudah terhubung.
                        // gmailEmail: Alamat Gmail yang dipakai.
                        // used: Apakah persetujuan ini sudah pernah dipakai untuk mengirim (mencegah kirim dua kali).
                        // job: Status tugas pengiriman email.
                        // suggestions: Saran alamat tujuan.
                        // testMode: Mode uji: email tidak ke perusahaan asli.
                        // plan: Rencana lampiran.
                        // sent: Lampiran yang sudah terkirim.
                        // agentBlockedReason: Alasan bila jalur agen menghalangi pengiriman email.
                        // onQueued: Dipanggil saat email masuk antrean.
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
                            // Perbarui state agar kartu langsung menampilkan "menunggu" tanpa memuat ulang. `...d` menyalin isi lama, lalu satu kunci diganti.
                            setEmailData((d) => ({ ...d, jobs: { ...d.jobs, [id]: { status: 'pending', error_message: null } } }))
                          }
                        />
                      );
                    })()}
                  </div>
                  {/* Tombol Periksa hanya pada tahap "review". */}
                  {placement.stage === 'review' && (
                    // Tombol Periksa: onClick memanggil handleReview(request).
                    // onClick: Klik membuka jendela tinjau untuk persetujuan ini.
                    // className: Kelas tampilan.
                    <button
                      onClick={() => handleReview(request)}
                      className="min-h-11 px-4 rounded-lg bg-[#0A5BE0] text-white text-sm font-semibold hover:bg-[#0256d3] transition inline-flex items-center gap-1.5 shrink-0 group-hover:shadow-md hover:-translate-y-0.5"
                    >
                      {/* Teks tombol. */}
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

      {/* Modal Periksa hanya bila ada persetujuan yang dipilih. */}
      {selectedRequest && (
        // ApprovalReviewModal: `open` memakai modalOpen; onClose menutup modal; onApproved, onRejected, onAnswersChanged memanggil fungsi di atas.
        // request: Persetujuan yang sedang ditinjau.
        // jobUrl: Tautan lowongannya.
        // open: Jendela terbuka atau tidak.
        // onClose: Dipanggil saat jendela ditutup:
        // onApproved: Dipanggil sesudah pengguna menekan Setujui di dalam jendela. Inilah gerbang persetujuan manusia.
        // onRejected: Dipanggil sesudah pengguna menolak.
        // onAnswersChanged: Dipanggil saat jawaban formulir diubah.
        <ApprovalReviewModal
          request={selectedRequest as any}
          jobUrl={emailData.jobUrls[selectedRequest.id]}
          open={modalOpen}
          onClose={() => {
            // tutup jendela,
            setModalOpen(false);
            // dan lupakan pilihan.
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

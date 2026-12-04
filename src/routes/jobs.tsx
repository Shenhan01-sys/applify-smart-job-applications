import { createFileRoute, redirect, Link } from "@tanstack/react-router";
import { useState, useEffect, useMemo, useRef } from "react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import AppShell from "@/components/app/AppShell";
import { AIJobScanner, type ScanFound } from "@/components/AIJobScanner";
import { AIApplyModal } from "@/components/AIApplyModal";
import { OffPortalImportModal } from "@/components/OffPortalImportModal";
import { JobCard, type JobData } from "@/components/JobCard";
import { ErrorState } from "@/components/ErrorState";
import { Search, Zap, Loader2, Brain, Target, BookmarkPlus } from "lucide-react";
import { describeError } from "@/lib/authErrors";
import { isMockMode } from "@/lib/appConfig";
import { buildSavedJobRow } from "@/lib/savedJob";
import { classifyJobChannel, needsBrowserExtension, runsExtensionFirst } from "@/lib/applyChannel";
import { isHighRiskJob } from "@/lib/jobSafety";
import { EXTENSION_GUIDE_HREF } from "@/lib/extensionConnect";
import {
  visibleJobs,
  SUPPORTED_PORTAL_SOURCES,
  OFF_PORTAL_SOURCES,
  jobSearchFilters,
  matchesJobSearch,
  matchesWorkplaceFilter,
  matchesCareerLevelFilter,
  workplaceQueryFilter,
  jobsEmptyState,
  freshJobsFilter,
  chunkList,
  dedupeJobs,
  jobsListView,
  jobsPageSubtitle,
  SCAN_URL_CHUNK,
  isExtensionBannerDismissed,
  dismissExtensionBanner,
  JOBS_PAGE_LIMIT,
  SCANNER_BUTTON_LABEL,
  SOURCE_FILTER_ALL,
  jobSourceOptions,
  matchesSourceFilter,
  sourceFilterEmptyState,
} from "@/lib/jobFilters";
import {
  HIGH_MATCH_THRESHOLD,
  computeJobCardMatch,
  computeJobOrderScore,
  hasUsableSkills,
  profileSkillList,
  sortByMatch,
  sortByScanOrder,
  type JobMatch,
  type ProfileRankContext,
} from "@/lib/matchScore";
import { profileService } from "@/services/profileService";
import { automationApi } from "@/services/automationApi";
import { APPLIED_LOAD_ERROR, type AppliedStatusMap } from "@/lib/appliedStatus";
import { useSubscription } from "@/hooks/useSubscription";
// Lowongan contoh dan id tersimpan hanya untuk mode demo eksplisit (VITE_MOCK_MODE=true).
import { mockJobs as mockJobsData, mockSavedJobIds } from "@/mocks/mockData";
import { loginSearchWithRedirect } from "@/lib/authRedirect";

export const Route = createFileRoute("/jobs")({
  validateSearch: (search: Record<string, unknown>): { cari?: string } =>
    typeof search.cari === "string" && search.cari.trim() ? { cari: search.cari } : {},
  beforeLoad: async ({ location }) => {
    if (isMockMode()) return;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw redirect({ to: "/login", search: loginSearchWithRedirect(location) });
  },
  head: () => ({ meta: [{ title: "Lowongan — Applify" }] }),
  component: JobsPage,
});

const FILTERS = [
  { key: "all", label: "Semua" },
  { key: "remote", label: "Remote" },
  { key: "hybrid", label: "Hybrid" },
  { key: "onsite", label: "Di kantor" },
  { key: "internship", label: "Magang" },
  { key: "fresh-grad", label: "Fresh Grad" },
  { key: "sma-smk", label: "SMA/SMK" },
  { key: "high-match", label: "Kecocokan 80% ke atas" },
  { key: "saved", label: "Tersimpan" },
] as const;

function JobsPage() {
  const { cari } = Route.useSearch();
  const [jobs, setJobs] = useState<JobData[]>([]);
  const [savedJobs, setSavedJobs] = useState<Set<string>>(new Set());
  // Gagal memuat daftar tersimpan: filter "Tersimpan" yang kosong belum tentu berarti belum ada yang disimpan.
  const [savedLoadFailed, setSavedLoadFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  // Ada kueri yang sedang berjalan (pencarian atau penyaring berubah). Hasil lama tidak boleh menimpa yang lebih baru.
  const [fetching, setFetching] = useState(false);
  const fetchSeq = useRef(0);
  const [searchQuery, setSearchQuery] = useState(cari ?? "");
  const [activeFilter, setActiveFilter] = useState<(typeof FILTERS)[number]["key"]>("all");
  const [hideRiskyJobs, setHideRiskyJobs] = useState(false);
  // STATUS UAT-037: SELESAI | unit+integrasi LOLOS (tests/jobSourceFilterUat037.test.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (filter Situs /jobs menampilkan 8 sumber dengan jumlah 198 akurat, bukti vault 51) | BEKU: jangan ubah
  // Penyaring Situs (portal sumber), dijalankan di klien atas lowongan yang termuat: pilihan dan jumlahnya diambil dari data itu.
  const [sourceFilter, setSourceFilter] = useState<string>(SOURCE_FILTER_ALL);

  useEffect(() => {
    if (cari !== undefined) setSearchQuery(cari);
  }, [cari]);
  const [showScanner, setShowScanner] = useState(false);
  // STATUS UAT-059: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/jobsSearchUiUat059.test.ts) | E2E BELUM
  // "Cari lowongan baru" sedang berjalan. Selama itu kartu hasil pencarian sebelumnya disembunyikan (jobsListView).
  const [scanning, setScanning] = useState(false);
  // Server mengembalikan satu halaman penuh: mungkin masih ada lowongan lain di luar yang termuat.
  const [pageFull, setPageFull] = useState(false);
  // Hasil "Cari Sekarang" terakhir. Selama terisi, daftar hanya memuat lowongan dengan external_url dari hasil itu.
  const [scanResult, setScanResult] = useState<ScanFound | null>(null);
  const [showOffPortalModal, setShowOffPortalModal] = useState(false);
  const [extensionBannerDismissed, setExtensionBannerDismissed] = useState<boolean>(() => isExtensionBannerDismissed());
  const [showApplyModal, setShowApplyModal] = useState(false);
  const [selectedJob, setSelectedJob] = useState<JobData | null>(null);
  const [loadError, setLoadError] = useState("");
  // Skill profil untuk skor kecocokan per pengguna. null = belum dimuat atau gagal (lihat skillsError).
  const [profileSkills, setProfileSkills] = useState<string[] | null>(null);
  const [profileRankCtx, setProfileRankCtx] = useState<ProfileRankContext>({});
  const [skillsError, setSkillsError] = useState("");
  // Id lowongan yang detail lengkapnya sudah diminta ke server (satu kali per lowongan), dan skor lama yang menahan urutan.
  const detailAttempts = useRef(new Set<string>());
  const [heldScores, setHeldScores] = useState<Map<string, number | null>>(new Map());
  // Kuota draf AI bulan ini dibaca dari database (get_quota_status). null = belum diketahui, jadi tidak ditampilkan.
  const { quota: draftQuota, reload: reloadQuota } = useSubscription();
  // STATUS UAT-023: SELESAI | unit+integrasi LOLOS (tests/appliedStatus.test.ts, tests/e2e/jobs-applied.spec.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs: Dexa Group dan Metrodata bertanda sudah dilamar, 7 kartu Dexa lain bertanda perusahaan sama, bukti vault 51) | BEKU: jangan ubah
  // Penanda sudah dilamar per lowongan (POST /api/jobs/applied-status, satu panggilan untuk seluruh daftar). Kunci = daftar id,
  // jadi detail yang dilengkapi server (mengganti baris dengan id sama) tidak memicu panggilan ulang.
  const [applied, setApplied] = useState<AppliedStatusMap>({});
  const [appliedError, setAppliedError] = useState("");
  const appliedSeq = useRef(0);
  const jobIdsKey = useMemo(() => jobs.map((j) => j.id).join(","), [jobs]);

  useEffect(() => {
    loadProfileSkills();
    if (isMockMode()) {
      setJobs(mockJobsData as JobData[]);
      setSavedJobs(new Set(mockSavedJobIds));
      setLoading(false);
      return;
    }
    fetchSavedJobs();
  }, []);

  // Pencarian dan penyaring tempat kerja (Remote, Hybrid, Di kantor) dijalankan di server, bukan hanya pada lowongan
  // yang sudah termuat. Tanpa ini, mencari "frontend" kosong bila 100 lowongan terbaru kebetulan bidang lain
  // (uji klik 2026-11-19), dan Remote kosong karena hampir semua lowongan remote ada di luar 200 terbaru.
  // Penyaring 80% tetap di klien: skornya per pengguna.
  useEffect(() => {
    if (isMockMode()) return;
    // Pencarian atau penyaring berubah: daftar yang tampil sudah milik penyaring sebelumnya (mis. kosong karena Remote).
    // Tandai "memperbarui" sekarang juga, jangan menunggu jeda ketik 350 ms, supaya klik "Semua" tidak tampak gagal
    // melepas Remote selama jawaban baru belum datang (uji E2E production 26 November 2026).
    setFetching(true);
    // Jawaban kueri sebelumnya yang masih di jalan tidak boleh menimpa daftar sebelum kueri baru dikirim.
    fetchSeq.current += 1;
    const t = setTimeout(() => fetchJobs(searchQuery), searchQuery ? 350 : 0);
    return () => clearTimeout(t);
  }, [searchQuery, activeFilter, scanResult]);

  const loadApplied = async (ids: string[]) => {
    const seq = ++appliedSeq.current;
    try {
      const map = await automationApi.getAppliedStatus(ids);
      if (seq !== appliedSeq.current) return;
      setApplied(map);
      setAppliedError("");
    } catch (err) {
      if (seq !== appliedSeq.current) return;
      console.error("Error loading applied status:", err);
      // Penanda lama dipertahankan (fakta lamaran tidak berubah), tetapi pengguna diberi tahu bahwa daftar mungkin belum lengkap.
      setAppliedError(APPLIED_LOAD_ERROR);
    }
  };
  const reloadApplied = () => {
    if (isMockMode() || jobs.length === 0) return;
    void loadApplied(jobs.map((j) => j.id));
  };
  useEffect(() => {
    if (isMockMode() || jobs.length === 0) {
      appliedSeq.current += 1;
      setApplied({});
      setAppliedError("");
      return;
    }
    // Jeda pendek: mengetik di kotak cari mengganti daftar berkali-kali, panggilan yang usang tidak perlu dikirim.
    const ids = jobs.map((j) => j.id);
    const t = setTimeout(() => void loadApplied(ids), 250);
    return () => clearTimeout(t);
  }, [jobIdsKey]);

  // Skill dari user_skills dan skills_used di pengalaman. Gagal memuat bukan berarti "tanpa skill": galatnya
  // ditampilkan dan skor tidak dihitung.
  const loadProfileSkills = async () => {
    try {
      setSkillsError("");
      let userId = "mock-user";
      if (!isMockMode()) {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) throw new Error("Not authenticated");
        userId = user.id;
      }
      setProfileSkills(profileSkillList(await profileService.getSkillSource(userId)));
      if (!isMockMode()) {
        try {
          const { data } = await supabase
            .from("profiles")
            .select("current_title, location")
            .eq("id", userId)
            .maybeSingle();
          if (data) setProfileRankCtx({ currentTitle: data.current_title ?? null, location: data.location ?? null });
        } catch {
          // Abaikan bila metadata profil opsional untuk ranking gagal dimuat
        }
      }
    } catch (err) {
      console.error("Error loading profile skills:", err);
      setProfileSkills(null);
      setSkillsError(`Kecocokan belum bisa dihitung. ${describeError(err, "Skill di profilmu belum bisa dimuat.")}`);
    }
  };

  const fetchJobs = async (search = "") => {
    const seq = ++fetchSeq.current;
    setFetching(true);
    try {
      setLoadError("");
      const scanUrls = scanResult?.urls ?? null;
      const buildQuery = () => {
        let query = supabase
          .from("jobs")
          .select("*")
          .eq("status", "active")
          // Hanya enam portal yang didukung dan lowongan off-portal milik pengguna (lib/jobFilters.ts).
          .in("platform_source", [...SUPPORTED_PORTAL_SOURCES, ...OFF_PORTAL_SOURCES])
          // Lowongan portal butuh alamat; lowongan pribadi off-portal boleh khusus email HR (external_url null).
          .or("external_url.not.is.null,platform_source.in.(off_portal_link,off_portal_poster,off_portal_caption)");
        for (const filter of jobSearchFilters(search)) query = query.or(filter);
        // Penyaring tempat kerja: saringan `or` tambahan, DAN dengan saringan lain (lib/jobFilters.ts).
        const workplaceFilter = workplaceQueryFilter(activeFilter);
        if (workplaceFilter) query = query.or(workplaceFilter);
        return query;
      };
      let data: JobData[] | null;
      let error: unknown = null;
      if (scanUrls) {
        // Hanya hasil "Cari Sekarang" terakhir, dicocokkan lewat external_url. Saringan umur tayang tidak dipakai:
        // lowongan itu baru saja ditemukan aktif di situs asal.
        const parts = await Promise.all(
          chunkList(scanUrls, SCAN_URL_CHUNK).map((urls) => buildQuery().in("external_url", urls).limit(JOBS_PAGE_LIMIT)),
        );
        error = parts.find((p) => p.error)?.error ?? null;
        const seen = new Set<string>();
        data = parts
          .flatMap((p) => (p.data ?? []) as JobData[])
          .filter((job) => (seen.has(job.id) ? false : (seen.add(job.id), true)));
      } else {
        // Lowongan yang tayang lebih dari JOB_MAX_AGE_DAYS hari lalu kemungkinan besar sudah ditutup di situs asal.
        // Urutan akhir ditentukan skor per pengguna di klien (jobs.match_score hanya satu angka global untuk semua orang).
        const res = await buildQuery().or(freshJobsFilter()).order("created_at", { ascending: false }).limit(JOBS_PAGE_LIMIT);
        data = res.data as JobData[] | null;
        error = res.error;
      }

      // Kueri yang lebih baru sudah berjalan (pencarian atau penyaring berubah): jawaban ini sudah usang.
      if (seq !== fetchSeq.current) return;
      if (error) throw error;
      // Akun asli tidak pernah diisi data contoh: tabel kosong berarti daftar kosong. Baris uji (localhost,
      // 127.0.0.1, httpbin, sumber e2e-mock) disaring di sini; datanya di database tidak diubah.
      // STATUS UAT-059: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/jobsSearchUiUat059.test.ts) | E2E BELUM
      // Lowongan kembar (id, alamat, atau isi yang sama persis) dibuang sebelum digambar, supaya jumlah di subjudul
      // sama dengan jumlah kartu (BL-016) dan kartu yang sama tidak muncul dua kali (Instacart di Greenhouse).
      setPageFull(!scanUrls && (data?.length ?? 0) >= JOBS_PAGE_LIMIT);
      setJobs(dedupeJobs(visibleJobs((data ?? []) as JobData[])));
      setHeldScores(new Map());
    } catch (err) {
      if (seq !== fetchSeq.current) return;
      console.error("Error fetching jobs:", err);
      setJobs([]);
      setLoadError(describeError(err, "Lowongan belum bisa dimuat."));
    } finally {
      if (seq === fetchSeq.current) {
        setLoading(false);
        setFetching(false);
      }
    }
  };

  const fetchSavedJobs = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { data, error } = await supabase
        .from("saved_jobs")
        .select("job_id")
        .eq("user_id", user.id);

      if (error) throw error;
      setSavedJobs(new Set(data?.map((j) => j.job_id) || []));
      setSavedLoadFailed(false);
    } catch (err) {
      console.error("Error fetching saved jobs:", err);
      setSavedJobs(new Set());
      setSavedLoadFailed(true);
      toast.error(describeError(err, "Daftar lowongan tersimpan belum bisa dimuat."));
    }
  };

  const toggleSaveJob = async (job: JobData) => {
    const jobId = job.id;
    if (isMockMode()) {
      setSavedJobs((prev) => {
        const next = new Set(prev);
        next.has(jobId) ? next.delete(jobId) : next.add(jobId);
        return next;
      });
      return;
    }
    const wasSaved = savedJobs.has(jobId);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        toast.error("Sesimu sudah berakhir. Masuk lagi untuk menyimpan lowongan.");
        return;
      }

      if (wasSaved) {
        const { error } = await supabase.from("saved_jobs").delete().eq("user_id", user.id).eq("job_id", jobId);
        if (error) throw error;
        setSavedJobs((prev) => {
          const next = new Set(prev);
          next.delete(jobId);
          return next;
        });
        toast.success("Lowongan dihapus dari daftar tersimpan.");
      } else {
        // Kolom company_name, role_title, dan platform wajib diisi di database; buildSavedJobRow mengisinya dari kartu.
        const { error } = await supabase.from("saved_jobs").insert(buildSavedJobRow(user.id, job));
        if (error) throw error;
        setSavedJobs((prev) => new Set(prev).add(jobId));
        toast.success("Lowongan disimpan.");
      }
    } catch (err) {
      console.error("Error toggling save:", err);
      // Status tersimpan tidak diubah di layar, jadi tampilan tetap sama dengan yang ada di database.
      toast.error(describeError(err, wasSaved ? "Lowongan belum bisa dihapus dari daftar tersimpan." : "Lowongan belum bisa disimpan."));
    }
  };

  const handleApply = (job: JobData) => {
    setSelectedJob(job);
    setShowApplyModal(true);
  };

  // Detail lengkap dari server (deskripsi, requirements, gaji) menggantikan baris lowongan di daftar, jadi skor
  // kecocokan dihitung ulang dari teks yang lengkap. Urutan kartu ditahan: kartu yang sedang dibuka tidak
  // berpindah tempat saat skornya berubah; urutan baru berlaku saat daftar dimuat ulang.
  const handleJobUpdated = (updated: JobData) => {
    const before = matches?.get(updated.id)?.score ?? null;
    setHeldScores((prev) => (prev.has(updated.id) ? prev : new Map(prev).set(updated.id, before)));
    setJobs((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));
    setSelectedJob((prev) => (prev && prev.id === updated.id ? updated : prev));
  };

  // STATUS BL-005: SELESAI | unit+integrasi LOLOS (tests/jobDetailStateBl005.test.ts, tests/e2e/jobs-detail-state-bl005.spec.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (Dealls Dexa QA 0%->80% (4/5), SEVIMA -> 57% (4/7), detail-enrich 11/11 dilengkapi, bukti vault 51) | BEKU: jangan ubah
  // Skor kecocokan per pengguna, dengan penanda untuk ringkasan yang menunggu detail.
  const matches = useMemo(
    () => new Map(jobs.map((job) => [job.id, computeJobCardMatch(job, profileSkills)] as const)),
    [jobs, profileSkills],
  );
  const matchOf = (job: JobData): JobMatch | null => matches?.get(job.id) ?? null;
  const scoreOf = (job: JobData): number | null => matchOf(job)?.score ?? null;
  const skillsReady = profileSkills !== null;
  const profileHasSkills = skillsReady ? hasUsableSkills(profileSkills) : null;

  // STATUS UAT-037: SELESAI | unit+integrasi LOLOS (tests/jobSourceFilterUat037.test.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (filter Situs /jobs menampilkan 8 sumber dengan jumlah 198 akurat, bukti vault 51) | BEKU: jangan ubah
  // Lowongan yang lolos semua penyaring dan pencarian KECUALI penyaring Situs. Jumlah per situs dihitung dari sini,
  // jadi angka di pilihan Situs sama dengan jumlah kartu yang tampil sesudah memilihnya.
  const preSourceJobs = jobs.filter((job) => {
    if (hideRiskyJobs && isHighRiskJob(job)) return false;
    const matchesSearch = matchesJobSearch(job, searchQuery);

    const matchesFilter =
      activeFilter === "all" ||
      // Remote, Hybrid, Di kantor: dibaca dari workplace_type dengan normalisasi yang sama seperti label kartu.
      matchesWorkplaceFilter(job, activeFilter) ||
      matchesCareerLevelFilter(job, activeFilter) ||
      (activeFilter === "high-match" && (scoreOf(job) ?? -1) >= HIGH_MATCH_THRESHOLD) ||
      (activeFilter === "saved" && savedJobs.has(job.id));

    return matchesSearch && matchesFilter;
  });
  const sourceOptions = jobSourceOptions(preSourceJobs, sourceFilter);
  const filteredJobs = preSourceJobs.filter((job) => matchesSourceFilter(job, sourceFilter));
  // Urutan kartu menggabungkan skor skill jujur dengan sinyal judul, lokasi, dan kebaruan (47.3 P1-04);
  // lencana persen di kartu tetap menampilkan rasio irisan skill murni dari computeMatch.
  const orderScoreOf = (job: JobData): number | null => {
    const base = heldScores.has(job.id) ? (heldScores.get(job.id) as number | null) : scoreOf(job);
    return computeJobOrderScore(job, base, profileRankCtx);
  };
  // STATUS UAT-022: SELESAI | unit+integrasi LOLOS (tests/searchHintsUiG6.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: "QA intern" Dealls 5 dari 5 kartu QA; "QA Engineer" Remote Greenhouse 0 hasil dengan petunjuk lokasi, bukti vault 51) | BEKU: jangan ubah
  // Selama daftar memuat hasil "Cari lowongan baru", kartu mengikuti urutan jawaban backend (kecocokan kata kunci lebih dulu).
  // Dulu semuanya diurutkan ulang menurut skill profil sehingga "QA intern" menampilkan lowongan lain di atas. Daftar biasa
  // (scanResult kosong) tetap memakai sortByMatch.
  const scanOrder = scanResult?.order;
  const shownJobs =
    scanOrder && scanOrder.size > 0
      ? sortByScanOrder(filteredJobs, (job) => scanOrder.get(String(job.external_url ?? "")), orderScoreOf)
      : sortByMatch(filteredJobs, orderScoreOf);
  const hasPortalJobs = useMemo(
    () =>
      shownJobs.some((job) => {
        const channel = classifyJobChannel(job);
        // REQ-061: ATS rawan CAPTCHA (Ashby, Lever, SmartRecruiters) juga dikerjakan ekstensi, jadi banner panduannya ikut tampil.
        return needsBrowserExtension(channel) || runsExtensionFirst(channel);
      }),
    [shownJobs],
  );

  // Keadaan kosong khusus tiap penyaring: menyebut berapa lowongan yang dimuat dan dicari, lalu apa yang bisa dicoba.
  const loadedScores = jobs.map(scoreOf).filter((s): s is number => s !== null);
  const baseEmptyState = jobsEmptyState({
    scanFoundNothing: scanResult?.total === 0,
    scanHints: scanResult?.hints,
    filter: activeFilter,
    searchQuery,
    loadedCount: jobs.length,
    savedCount: savedJobs.size,
    savedLoadFailed,
    profileHasSkills,
    skillsError,
    scoredCount: loadedScores.length,
    topScore: loadedScores.length > 0 ? Math.max(...loadedScores) : null,
  });
  // STATUS UAT-037: SELESAI | unit+integrasi LOLOS (tests/jobSourceFilterUat037.test.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (filter Situs /jobs menampilkan 8 sumber dengan jumlah 198 akurat, bukti vault 51) | BEKU: jangan ubah
  // Bila penyaring Situs yang mengosongkan daftar, teks kosongnya menyebut situs itu (bukan saran umum).
  const sourceEmpty = sourceFilterEmptyState({ source: sourceFilter, candidateCount: preSourceJobs.length, shownCount: shownJobs.length });
  const emptyState = sourceEmpty ? { ...baseEmptyState, ...sourceEmpty, action: null } : baseEmptyState;
  // Kartu hanya disembunyikan bila ada hasil pencarian sebelumnya (scanResult): daftar biasa tetap bisa dibaca selama
  // pencarian pertama berjalan, seperti sebelumnya.
  const hideStaleList = scanning && scanResult !== null;
  const listView = jobsListView({ loading, scanning: hideStaleList, fetching, hasError: Boolean(loadError), shownCount: shownJobs.length });
  // Lowongan dengan kecocokan tinggi untuk profilmu. Ini hanya hitungan, bukan fitur Golden Window.
  const strongMatches = jobs.filter((j) => (scoreOf(j) ?? -1) >= HIGH_MATCH_THRESHOLD).length;

  return (
    <AppShell>
      <header className="mb-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold">Lowongan</h1>
            <p className="text-muted-foreground text-sm mt-1">
              {jobsPageSubtitle({
                loading,
                scanning: hideStaleList,
                scanTotal: scanResult ? scanResult.total : null,
                loadedCount: jobs.length,
                shownCount: shownJobs.length,
                pageFull,
                searchQuery,
              })}
            </p>
            {scanResult && (
              <button
                type="button"
                data-testid="show-all-jobs"
                onClick={() => setScanResult(null)}
                className="mt-2 min-h-11 text-sm font-semibold text-[#0A5BE0] underline underline-offset-2 hover:text-[#16150F]"
              >
                Tampilkan semua lowongan
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {draftQuota && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0A5BE0]/10 text-[#0A5BE0] px-3 py-1.5 text-xs font-bold">
                <Target className="h-3.5 w-3.5" aria-hidden="true" />
                {draftQuota.remaining > 0
                  ? `${draftQuota.remaining} draf AI tersisa bulan ini`
                  : "Draf AI bulan ini habis, kuota direset bulan depan"}
              </span>
            )}
            {strongMatches > 0 && !hideStaleList && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#D2F801] text-[#16150F] px-3 py-1.5 text-xs font-bold">
                <Zap className="h-3.5 w-3.5" aria-hidden="true" /> {strongMatches} kecocokan tinggi
              </span>
            )}
          </div>
        </div>

        {/* Pemindai lowongan & impor off-portal */}
        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setShowScanner(!showScanner)}
            // Panel tidak bisa ditutup selama pencarian berjalan: tombol Batalkan ada di dalam panel.
            disabled={scanning}
            aria-expanded={showScanner}
            aria-controls="panel-pemindai"
            className="w-full min-h-12 rounded-xl border-2 border-[#0A5BE0] bg-[#0A5BE0]/5 text-[#0A5BE0] font-semibold text-sm hover:bg-[#0A5BE0]/10 transition flex items-center justify-center gap-2 px-4 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <Brain className="h-4 w-4 shrink-0" aria-hidden="true" />
            {showScanner ? "Tutup pencarian lowongan" : SCANNER_BUTTON_LABEL}
          </button>
          <button
            type="button"
            data-testid="open-offportal-modal"
            onClick={() => setShowOffPortalModal(true)}
            className="w-full min-h-12 rounded-xl border-2 border-[#16150F] bg-white text-[#16150F] font-semibold text-sm hover:bg-[#16150F]/5 transition flex items-center justify-center gap-2 px-4"
          >
            <BookmarkPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
            Impor Poster / Link Off-Portal
          </button>
        </div>

        {showScanner && (
          <div id="panel-pemindai" className="mt-4">
            <AIJobScanner
              onScanningChange={setScanning}
              onComplete={(found) => {
                // STATUS UAT-059: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/jobsSearchUiUat059.test.ts) | E2E BELUM
                // Kosongkan kartu lama dan tandai "memuat" sebelum hasil baru dimuat dari database, supaya kartu pencarian
                // sebelumnya tidak sempat tampil lagi sesaat setelah pencarian selesai.
                setJobs([]);
                setFetching(true);
                // STATUS UAT-039: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/jobsScanResultList.test.ts) | E2E BELUM
                // Pencarian tanpa hasil (total 0): daftar dikosongkan, bukan kartu pencarian sebelumnya.
                // Tanpa URL padahal ada hasil (semua ditolak saat disimpan): muat ulang daftar biasa.
                if (found.urls.length > 0 || found.total === 0) setScanResult(found);
                else {
                  setScanResult(null);
                  fetchJobs(searchQuery);
                }
              }}
            />
          </div>
        )}

        {/* Pencarian dan penyaring */}
        <div className="mt-5">
          <label htmlFor="cari-lowongan" className="sr-only">Cari posisi, perusahaan, atau lokasi</label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <input
              id="cari-lowongan"
              type="search"
              placeholder="Cari posisi, perusahaan, atau lokasi..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-xl border-2 border-[#999999] pl-11 pr-4 h-12 text-base md:text-sm placeholder:text-muted-foreground focus:outline-none focus:border-[#0A5BE0] bg-white"
            />
          </div>
        </div>
        <div role="group" aria-label="Saring lowongan" className="mt-4 flex flex-wrap gap-2">
          {FILTERS.map((filter) => (
            <button
              key={filter.key}
              type="button"
              onClick={() => setActiveFilter(filter.key)}
              aria-pressed={activeFilter === filter.key}
              className={`min-h-11 text-sm px-4 py-2 rounded-full border-2 transition ${
                activeFilter === filter.key
                  ? "bg-[#0A5BE0] text-white border-[#0A5BE0]"
                  : "border-[#999999] text-muted-foreground hover:text-foreground hover:border-[#0A5BE0]"
              }`}
            >
              {filter.label}
            </button>
          ))}
          {/* STATUS UAT-037: SELESAI | unit+integrasi LOLOS (tests/jobSourceFilterUat037.test.ts, tests/e2e/jobs-source-filter-uat037.spec.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (filter Situs /jobs menampilkan 8 sumber dengan jumlah 198 akurat, bukti vault 51) | BEKU: jangan ubah */}
          <div className="inline-flex min-h-11 items-center gap-2">
            <label htmlFor="filter-source" className="text-sm font-medium text-muted-foreground">
              Situs
            </label>
            <select
              id="filter-source"
              data-testid="filter-source"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className={`min-h-11 max-w-[14rem] rounded-full border-2 bg-white px-4 py-2 text-base md:text-sm transition focus:outline-none focus:border-[#0A5BE0] ${
                sourceFilter === SOURCE_FILTER_ALL ? "border-[#999999] text-foreground" : "border-[#0A5BE0] text-[#0A5BE0] font-semibold"
              }`}
            >
              <option value={SOURCE_FILTER_ALL}>{`Semua situs (${preSourceJobs.length})`}</option>
              {sourceOptions.map((option) => (
                <option key={option.source} value={option.source}>
                  {`${option.label} (${option.count})`}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => setHideRiskyJobs((prev) => !prev)}
            aria-pressed={hideRiskyJobs}
            className={`min-h-11 text-sm px-4 py-2 rounded-full border-2 transition ${
              hideRiskyJobs
                ? "bg-red-700 text-white border-red-700"
                : "border-[#999999] text-muted-foreground hover:text-foreground hover:border-red-700"
            }`}
          >
            Sembunyikan indikasi berisiko
          </button>
        </div>
        {/* Panduan kontekstual: hanya tampil bila daftar menampilkan lowongan portal yang butuh ekstensi dan belum ditutup pengguna. */}
        {!loading && !hideStaleList && hasPortalJobs && !extensionBannerDismissed && (
          <div
            role="note"
            data-testid="jobs-extension-banner"
            className="mt-3 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[#0A5BE0]/20 bg-[#0A5BE0]/5 px-4 py-3 text-xs text-[#16150F]"
          >
            <div className="min-w-0 flex-1 space-y-1.5 leading-relaxed">
              <p>
                Lowongan berlabel <strong>Portal · Butuh Ekstensi</strong> (Dealls) atau <strong>Formulir ATS · Ekstensi</strong> (Ashby, Lever, SmartRecruiters) diisi lewat Ekstensi Browser{" "}
                <strong>khusus laptop (Chrome atau Edge)</strong> dan tidak bisa dipasang di HP. Ekstensi mengisi formulir lalu mengirimnya sesudah kamu menyetujui. Bila ada CAPTCHA atau kolom wajib yang belum terjawab, ekstensi berhenti; kamu menyelesaikannya lalu menekan Kirim Sekarang di panel ekstensi.
              </p>
              <p className="text-muted-foreground">
                Memakai HP atau belum memasang ekstensi? Pilih lowongan dari <strong>situs karier perusahaan</strong> berlabel Formulir ATS · Agen (diisi dan dikirim agen server setelah kamu menekan Setujui) atau lamaran <strong>Email Gmail</strong> (dikirim lewat Gmail kamu setelah Setujui).
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5">
                <Link
                  to="/settings"
                  hash="ekstensi"
                  className="inline-flex min-h-11 items-center font-semibold text-[#0A5BE0] underline underline-offset-2"
                >
                  Pasang dan hubungkan ekstensi
                </Link>
                <a
                  href={EXTENSION_GUIDE_HREF}
                  className="inline-flex min-h-11 items-center font-semibold text-[#0A5BE0] underline underline-offset-2"
                >
                  Lihat panduan ekstensi
                </a>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                dismissExtensionBanner();
                setExtensionBannerDismissed(true);
              }}
              aria-label="Tutup panduan ekstensi"
              className="min-h-11 shrink-0 rounded-lg border border-[#0A5BE0]/30 bg-white px-3 text-xs font-semibold text-[#0A5BE0] transition hover:bg-[#0A5BE0]/10"
            >
              Tutup
            </button>
          </div>
        )}
      </header>

      {/* Daftar lowongan */}
      {listView === "scanning" ? (
        // STATUS UAT-059: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/jobsSearchUiUat059.test.ts) | E2E BELUM
        <div role="status" data-testid="jobs-scanning-state" className="flex flex-col items-center justify-center gap-2 py-20 text-center">
          <Loader2 className="h-8 w-8 animate-spin text-[#0A5BE0]" aria-hidden="true" />
          <p className="font-semibold">Mencari lowongan baru...</p>
          <p className="max-w-md text-sm text-muted-foreground">
            Kartu hasil pencarian sebelumnya disembunyikan sampai pencarian ini selesai. Pencarian dari banyak situs bisa memakan waktu lebih dari satu menit.
          </p>
        </div>
      ) : listView === "loading" ? (
        <div role="status" className="flex items-center justify-center py-20">
          <Loader2 className="h-8 w-8 animate-spin text-[#0A5BE0]" aria-hidden="true" />
          <span className="ml-3 text-muted-foreground">Memuat lowongan...</span>
        </div>
      ) : listView === "error" ? (
        <ErrorState
          title="Lowongan belum bisa dimuat"
          message={loadError}
          onRetry={() => { setLoading(true); fetchJobs(searchQuery); }}
        />
      ) : listView === "list" ? (
        <>
          {fetching && (
            <p role="status" className="mb-3 inline-flex items-center gap-2 rounded-full border border-[#0A5BE0]/20 bg-[#0A5BE0]/5 px-3 py-1.5 text-xs font-medium text-[#0A5BE0]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              Memperbarui daftar lowongan...
            </p>
          )}
          {appliedError && (
            <div role="alert" data-testid="applied-load-error" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border-2 border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <span className="min-w-0 flex-1">{appliedError}</span>
              <button type="button" onClick={reloadApplied} className="min-h-11 rounded-lg bg-amber-600 px-4 font-semibold text-white">
                Coba lagi
              </button>
            </div>
          )}
          {skillsError && (
            <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border-2 border-red-200 bg-red-50 p-3 text-sm text-red-700">
              <span className="min-w-0 flex-1">{skillsError}</span>
              <button type="button" onClick={loadProfileSkills} className="min-h-11 rounded-lg bg-red-600 px-4 font-semibold text-white">
                Coba lagi
              </button>
            </div>
          )}
        <ul className="space-y-4" aria-label="Daftar lowongan">
          {shownJobs.map((job, i) => (
            <li key={job.id} style={{ animation: `fadeInUp 0.35s ease-out ${i * 0.05}s both` }}>
              <JobCard
                job={job}
                match={matchOf(job)}
                matchUnavailable={skillsError ? "Kecocokan belum bisa dihitung. Skill profilmu belum termuat." : undefined}
                isSaved={savedJobs.has(job.id)}
                onToggleSave={() => toggleSaveJob(job)}
                onApply={() => handleApply(job)}
                onJobUpdated={handleJobUpdated}
                applied={applied[job.id]}
                outsideIndonesia={Boolean(scanResult?.outsideUrls?.has(String(job.external_url ?? "")))}
                detailAttempts={detailAttempts.current}
              />
            </li>
          ))}
        </ul>
        </>
      ) : (
        <div data-testid="jobs-empty-state" className="text-center py-16">
          <Brain className="h-12 w-12 mx-auto text-[#999999] mb-4" aria-hidden="true" />
          <h2 className="text-lg font-semibold mb-2">{emptyState.title}</h2>
          <p className="mx-auto max-w-md text-sm text-muted-foreground mb-6">{emptyState.text}</p>
          {/* STATUS UAT-022: SELESAI | unit+integrasi LOLOS (tests/searchHintsUiG6.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: "QA intern" Dealls 5 dari 5 kartu QA; "QA Engineer" Remote Greenhouse 0 hasil dengan petunjuk lokasi, bukti vault 51) | BEKU: jangan ubah */}
          {emptyState.hints && emptyState.hints.length > 0 && (
            <div className="mx-auto mb-6 max-w-md space-y-2 rounded-xl border-2 border-amber-300 bg-amber-50 p-3.5 text-left text-sm text-amber-900">
              {emptyState.hints.map((hint, i) => (
                <p key={`${hint.code}-${i}`} data-testid="search-hint" data-hint-code={hint.code}>
                  {hint.message}
                </p>
              ))}
            </div>
          )}
          {emptyState.action === "profile" && (
            <Link to="/profile" className="inline-flex min-h-11 items-center rounded-xl bg-[#0A5BE0] px-6 text-sm font-semibold text-white hover:opacity-90 transition">
              Buka Profil
            </Link>
          )}
          {emptyState.action === "scanner" && !showScanner && (
            <button
              type="button"
              onClick={() => setShowScanner(true)}
              className="min-h-11 px-6 rounded-xl bg-[#0A5BE0] text-white font-semibold text-sm hover:opacity-90 transition"
            >
              {SCANNER_BUTTON_LABEL}
            </button>
          )}
        </div>
      )}

      {/* Modal Impor Lowongan Off-Portal (Poster, Caption, Link, QR) */}
      <OffPortalImportModal
        open={showOffPortalModal}
        onOpenChange={setShowOffPortalModal}
        onSaved={() => {
          if (!isMockMode()) void fetchJobs(searchQuery);
        }}
        onApplySavedJob={handleApply}
      />

      {/* Modal AI Apply */}
      {showApplyModal && selectedJob && (
        <AIApplyModal
          jobId={selectedJob.id}
          jobTitle={selectedJob.title}
          company={selectedJob.company}
          jobData={selectedJob}
          match={matchOf(selectedJob)}
          profileSkills={profileSkills}
          applied={applied[selectedJob.id]}
          onClose={() => { setShowApplyModal(false); setSelectedJob(null); reloadApplied(); }}
          onSuccess={() => { fetchJobs(searchQuery); reloadQuota(); }}
          onDraftCreated={() => { reloadQuota(); reloadApplied(); }}
        />
      )}
    </AppShell>
  );
}

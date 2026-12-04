// STATUS UAT-065: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/appliedStatus.test.ts, tests/e2e/jobs-applied.spec.ts) | E2E BELUM
// Sebelumnya UAT-023 BEKU; dibuka atas izin Hans 4 Des 2026 (REQ-072): posisi berbeda di perusahaan sama tampil sebagai info tanpa memblokir tombol Lamar.
/**
 * Penanda "sudah dilamar" di daftar lowongan (UAT-023, REQ-038, diperbarui UAT-065/REQ-072).
 *
 * Server (POST /api/jobs/applied-status, backend services/applied-status.ts) memakai aturan yang sama dengan penjaga
 * lamaran ganda saat Setujui (409 already_applied): satu lowongan/posisi satu lamaran; posisi berbeda di perusahaan
 * yang sama tetap diperbolehkan (`blocks_apply: false`, tampil sebagai info saja). Berkas ini hanya mengubah jawaban
 * server menjadi teks dan keadaan tombol. Tidak ada aturan perusahaan di sini, supaya tidak ada aturan kedua yang bisa
 * berbeda dari penjaga.
 *
 * TypeScript murni tanpa impor, supaya jalan di bawah `node --test`. Masukan dari server tidak dipercaya: bentuk yang
 * rusak tidak pernah melempar galat, hanya tidak menghasilkan penanda.
 */

export interface AppliedSentMarker {
  kind: "same_job" | "same_company";
  submitted_at: string | null;
  /** Tanggal WIB berbahasa Indonesia dari server ("29 November 2026"); kosong bila tanggal tidak terbaca. */
  date_label: string;
  /** Nama perusahaan seperti yang dilihat pengguna pada kartu ini. */
  company: string;
  /** Hanya same_company: lowongan yang sudah dilamar. */
  prior_company: string | null;
  prior_title: string | null;
  application_id: string;
}

export type AppliedStage = "pending_approval" | "ready" | "draft";

export interface AppliedProgressMarker {
  stage: AppliedStage;
  application_id: string | null;
  approval_id: string | null;
  expires_at: string | null;
}

export interface JobAppliedStatus {
  sent: AppliedSentMarker | null;
  in_progress: AppliedProgressMarker | null;
  /** Tombol "Lamar dengan AI" sebaiknya dinonaktifkan: drafnya pasti ditolak saat Setujui. */
  blocks_apply: boolean;
  /** Penjaga kirim berlaku di kanal lowongan ini (worker atau ekstensi). */
  guard_applies: boolean;
}

export type AppliedStatusMap = Record<string, JobAppliedStatus>;

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function parseSent(raw: unknown): AppliedSentMarker | null {
  if (!isRecord(raw)) return null;
  const kind = raw.kind === "same_job" || raw.kind === "same_company" ? raw.kind : null;
  if (!kind) return null;
  return {
    kind,
    submitted_at: strOrNull(raw.submitted_at),
    date_label: str(raw.date_label),
    company: str(raw.company),
    prior_company: strOrNull(raw.prior_company),
    prior_title: strOrNull(raw.prior_title),
    application_id: str(raw.application_id),
  };
}

function parseProgress(raw: unknown): AppliedProgressMarker | null {
  if (!isRecord(raw)) return null;
  const stage = raw.stage === "pending_approval" || raw.stage === "ready" || raw.stage === "draft" ? raw.stage : null;
  if (!stage) return null;
  return {
    stage,
    application_id: strOrNull(raw.application_id),
    approval_id: strOrNull(raw.approval_id),
    expires_at: strOrNull(raw.expires_at),
  };
}

/** Jawaban POST /api/jobs/applied-status ({ statuses }) menjadi peta per id lowongan. Bentuk salah = peta kosong. */
export function parseAppliedStatuses(raw: unknown): AppliedStatusMap {
  const statuses = isRecord(raw) && isRecord(raw.statuses) ? raw.statuses : null;
  if (!statuses) return {};
  const out: AppliedStatusMap = {};
  for (const [jobId, value] of Object.entries(statuses)) {
    if (!isRecord(value)) continue;
    const sent = parseSent(value.sent);
    const inProgress = parseProgress(value.in_progress);
    if (!sent && !inProgress) continue;
    out[jobId] = {
      sent,
      in_progress: inProgress,
      blocks_apply: value.blocks_apply === true,
      guard_applies: value.guard_applies !== false,
    };
  }
  return out;
}

export type AppliedTone = "sent" | "company" | "progress";

export interface AppliedBadge {
  tone: AppliedTone;
  /** Teks lencana, mis. "Sudah dilamar pada 3 Desember 2026". */
  text: string;
  /** Kalimat tambahan di bawah lencana (lowongan yang sebelumnya dilamar), bila ada. */
  detail: string | null;
  /** Tautan status, hanya untuk lamaran yang sedang berjalan. */
  link: { to: "/approvals" | "/applications"; label: string } | null;
}

export interface AppliedView {
  badges: AppliedBadge[];
  /** Mengganti teks tombol "Lamar dengan AI". null = teks bawaan. */
  applyLabel: string | null;
  /** Tombol dinonaktifkan: drafnya pasti ditolak saat Setujui, jadi kuota AI tidak dipakai. */
  applyDisabled: boolean;
  /** Alasan tombol dinonaktifkan, tampil di dekat tombol. */
  applyReason: string | null;
  /** Peringatan yang tidak memblokir (kanal email atau manual: penjaga tidak dipasang di sana). */
  warning: string | null;
}

export const EMPTY_APPLIED_VIEW: AppliedView = { badges: [], applyLabel: null, applyDisabled: false, applyReason: null, warning: null };

/** "Sudah dilamar pada 3 Desember 2026"; tanpa tanggal: "Sudah dilamar". */
export function sentJobText(sent: Pick<AppliedSentMarker, "date_label">): string {
  return sent.date_label ? `Sudah dilamar pada ${sent.date_label}` : "Sudah dilamar";
}

/** "Sudah melamar ke Cermati pada 4 Desember 2026"; tanpa tanggal: "Sudah melamar ke Cermati sebelumnya". */
export function sentCompanyText(sent: Pick<AppliedSentMarker, "company" | "date_label">): string {
  const name = sent.company.trim() || "perusahaan ini";
  return sent.date_label ? `Sudah melamar ke ${name} pada ${sent.date_label}` : `Sudah melamar ke ${name} sebelumnya`;
}

/** Lowongan yang dulu dilamar, bila penulisannya membantu pengguna mengenalinya. */
function priorDetail(sent: AppliedSentMarker): string | null {
  const title = sent.prior_title?.trim();
  if (!title) return null;
  const prior = sent.prior_company?.trim();
  const sameName = !prior || prior.toLowerCase() === sent.company.trim().toLowerCase();
  return sameName ? `Lowongan yang dilamar: ${title}.` : `Lowongan yang dilamar: ${title} di ${prior}.`;
}

export const APPLIED_STAGE_TEXT: Record<AppliedStage, string> = {
  pending_approval: "Menunggu persetujuanmu",
  ready: "Lamaran siap dikirim, belum terkirim",
  draft: "Draf sudah dibuat, belum diajukan",
};

const PROGRESS_LINK: Record<AppliedStage, { to: "/approvals" | "/applications"; label: string }> = {
  pending_approval: { to: "/approvals", label: "Buka Persetujuan" },
  ready: { to: "/approvals", label: "Lihat di Persetujuan" },
  draft: { to: "/applications", label: "Lihat draf di Lamaran Saya" },
};

export const SAME_JOB_REASON =
  "Lamaran ke lowongan ini sudah terkirim. Applify tidak mengirim dua kali ke lowongan yang sama, jadi kuota AI tidak dipakai.";
export const SAME_COMPANY_REASON =
  "Applify hanya mengirim satu lamaran per perusahaan agar tidak dobel. Draf untuk lowongan ini akan ditolak saat disetujui, jadi kuota AI tidak dipakai.";
// STATUS UAT-065: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/appliedStatus.test.ts, tests/e2e/jobs-applied.spec.ts) | E2E BELUM
export const SAME_COMPANY_WARNING =
  "Kamu sudah pernah melamar posisi lain di perusahaan ini. Selama posisinya berbeda, kamu tetap boleh melamar.";
export const CONTINUE_APPLICATION_LABEL = "Lanjutkan lamaran";

/** Tampilan penanda untuk satu lowongan. Tanpa status = tampilan kosong (tombol Lamar bawaan). */
export function appliedView(status: JobAppliedStatus | null | undefined): AppliedView {
  if (!status || (!status.sent && !status.in_progress)) return EMPTY_APPLIED_VIEW;

  const badges: AppliedBadge[] = [];
  const { sent, in_progress: progress } = status;

  if (sent?.kind === "same_job") {
    badges.push({ tone: "sent", text: sentJobText(sent), detail: null, link: null });
  } else if (sent?.kind === "same_company") {
    badges.push({ tone: "company", text: sentCompanyText(sent), detail: priorDetail(sent), link: null });
  }
  if (progress) {
    badges.push({ tone: "progress", text: APPLIED_STAGE_TEXT[progress.stage], detail: null, link: PROGRESS_LINK[progress.stage] });
  }

  let applyLabel: string | null = null;
  let applyDisabled = false;
  let applyReason: string | null = null;
  let warning: string | null = null;

  if (sent && status.blocks_apply) {
    applyDisabled = true;
    applyLabel = sent.kind === "same_job" ? "Sudah dilamar" : "Perusahaan sudah dilamar";
    applyReason = sent.kind === "same_job" ? SAME_JOB_REASON : SAME_COMPANY_REASON;
  } else if (sent?.kind === "same_company") {
    warning = SAME_COMPANY_WARNING;
  }
  // Draf atau persetujuan yang sudah ada dibuka kembali (jendela menampilkan draf yang ada tanpa memakai kuota).
  if (!applyDisabled && progress) applyLabel = CONTINUE_APPLICATION_LABEL;

  return { badges, applyLabel, applyDisabled, applyReason, warning };
}

/** Pesan saat penanda gagal dimuat: tidak adanya penanda tidak boleh dibaca sebagai "belum dilamar". */
export const APPLIED_LOAD_ERROR =
  "Penanda lowongan yang sudah dilamar belum bisa dimuat, jadi lowongan tanpa penanda belum tentu belum dilamar. Server tetap menolak lamaran ganda saat Setujui.";

/** Bagi daftar id menjadi potongan yang muat satu permintaan (batas server 300 id). */
export const APPLIED_STATUS_CHUNK = 300;

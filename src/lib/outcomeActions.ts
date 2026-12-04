import { isAgentApplyBusy, isExtensionJobStale, type AgentApplyRow } from "./agentApplyStatus.ts";
import { classifyJobChannel } from "./applyChannel.ts";
import { describeApiError, parseApiError } from "./apiErrors.ts";
import { APPROVAL_VALID_TEXT } from "./approvalExpiry.ts";
import type { ApprovalStage } from "./approvalTabs.ts";
import { isExtensionHandoffRow } from "./extensionConsent.ts";
import { questionsToAnswer } from "./formQuestions.ts";
import { manualSubmitState, safeJobUrl } from "./manualSubmit.ts";
import { awaitingCodeState, isCodeTimeout } from "./securityCode.ts";

/**
 * Tindakan di kartu persetujuan: tidak boleh ada status buntu (keputusan Hans, 26 November 2026).
 *
 * Setiap tahap (ApprovalStage) wajib punya paling sedikit satu tindakan yang selalu ada, apa pun datanya
 * (`ALWAYS_ACTION`). Tindakan lain muncul bila datanya ada (tautan lowongan, ekstensi yang mendukung situs itu, dan seterusnya).
 * Komponen OutcomeActions menggambar persis daftar dari `panelActions`; tes tests/statusActions.test.ts menjaga bahwa
 * setiap tahap, dengan data sekecil apa pun, tetap punya tindakan.
 *
 * Hasil kirim yang tidak pasti (kirim belum terkonfirmasi, kode keamanan tidak masuk, persetujuan kedaluwarsa tanpa
 * kejelasan, lamaran yang dikirim di luar Applify) punya tiga tindakan yang dikerjakan backend, bukan browser:
 *   Sudah terkirim            POST /api/approvals/:id/mark-sent   -> Terkirim, ditandai konfirmasi pengguna
 *   Belum terkirim, ulangi    POST /api/approvals/:id/not-sent    -> persetujuan baru (pending)
 *   Tutup                     POST /api/approvals/:id/close       -> Riwayat, Ditutup
 *
 * Fungsi murni tanpa React dan tanpa Supabase, supaya bisa dites dengan `node --test`.
 */

export type StatusActionId =
  | "review"
  | "confirm_sent"
  | "retry_fresh"
  | "open_form"
  | "close"
  | "rerun"
  | "continue_extension"
  | "refresh"
  | "email_panel"
  | "view_application"
  | "reapply"
  | "view_new_approval";

export const ACTION_LABEL: Record<StatusActionId, string> = {
  review: "Periksa",
  confirm_sent: "Sudah terkirim",
  retry_fresh: "Belum terkirim, ulangi",
  open_form: "Buka formulir lowongan",
  close: "Tutup",
  rerun: "Coba lagi",
  continue_extension: "Lanjutkan di ekstensi",
  refresh: "Muat ulang status",
  email_panel: "Kirim lewat panel Email",
  view_application: "Lihat di Lamaran Saya",
  reapply: "Ajukan lagi dari Lowongan",
  view_new_approval: "Lihat persetujuan baru",
};

/** Semua tindakan yang mungkin pada tiap tahap kartu. Daftar ini dokumentasi sekaligus bahan tes penjaga. */
export const STAGE_ACTIONS: Record<ApprovalStage, readonly StatusActionId[]> = {
  review: ["review"],
  checking: ["refresh", "open_form"],
  not_started: ["rerun", "refresh", "open_form"],
  fill_yourself: ["confirm_sent", "open_form", "close"],
  send_by_email: ["email_panel", "confirm_sent", "open_form", "close"],
  processing: ["refresh", "open_form"],
  needs_action: ["rerun", "continue_extension", "confirm_sent", "retry_fresh", "open_form", "close", "refresh"],
  filled_not_sent: ["rerun", "confirm_sent", "open_form", "close"],
  unverified: ["confirm_sent", "retry_fresh", "open_form", "close"],
  test_mode: ["email_panel", "open_form", "close"],
  failed_retry: ["rerun", "continue_extension", "open_form", "close"],
  sent: ["view_application"],
  rejected: ["reapply"],
  expired: ["confirm_sent", "retry_fresh", "open_form", "close", "reapply"],
  replaced: ["view_new_approval"],
  closed: ["reapply"],
};

/**
 * Tindakan yang selalu ada pada tahap itu, tanpa syarat data: tidak butuh tautan lowongan, ekstensi, atau baris agen.
 * `review` dan `email_panel` dipenuhi komponen lain (tombol Periksa dan panel Email); sisanya digambar OutcomeActions.
 */
export const ALWAYS_ACTION: Record<ApprovalStage, StatusActionId> = {
  review: "review",
  checking: "refresh",
  not_started: "refresh",
  fill_yourself: "close",
  send_by_email: "close",
  processing: "refresh",
  needs_action: "refresh",
  filled_not_sent: "close",
  unverified: "confirm_sent",
  test_mode: "close",
  failed_retry: "close",
  sent: "view_application",
  rejected: "reapply",
  expired: "reapply",
  replaced: "view_new_approval",
  closed: "reapply",
};

export interface PanelInput {
  stage: ApprovalStage;
  /** approval_requests.status. Hanya persetujuan yang disetujui bisa dikonfirmasi, diulang, atau ditutup. */
  approvalStatus?: string | null;
  row?: AgentApplyRow | null;
  /** Waktu pembanding untuk tugas ekstensi yang macet (isExtensionJobStale); bawaannya Date.now(). */
  now?: number;
  /** jobs.external_url; hanya http(s) yang dipakai. */
  jobUrl?: string | null;
  platform?: string | null;
  /**
   * Kunci pertanyaan yang jawabannya sudah tersimpan sebelum percobaan terbaru tetapi tetap dilaporkan belum terjawab
   * (`answeredButStillAsked`). Hanya dibaca untuk log Ekstensi Browser; null atau kosong berarti belum diketahui.
   */
  answeredKeys?: ReadonlySet<string> | null;
}

// STATUS UAT-067: DIPERBAIKI 2026-12-05 | unit+integrasi LOLOS (tests/uat067WorkerAnsweredKeys.test.ts) | E2E BELUM
/**
 * Pertanyaan yang masih punya kolom jawaban di kartu: pertanyaan yang jawabannya sudah tersimpan tetapi tetap tidak
 * terisi (AgentQuestions menampilkannya sebagai "Isi sendiri di halaman lowongan", tanpa kolom; AgentQuestions.tsx
 * `partitionAnswered`) tidak dihitung: kartu tidak lagi menunggu jawaban, jadi panel wajib memberi jalan keluar.
 * Berlaku untuk log Ekstensi Browser MAUPUN log worker, sama dengan formulirnya (UAT-067: dulu hanya ekstensi, sehingga log worker
 * dengan semua pertanyaan terjawab tetap menahan hasOwnForm dan menyembunyikan "Lanjutkan di ekstensi" dan "Coba lagi").
 */
export function questionsWithOwnForm(row: AgentApplyRow | null | undefined, answeredKeys?: ReadonlySet<string> | null) {
  const all = questionsToAnswer(row);
  if (!answeredKeys || answeredKeys.size === 0) return all;
  return all.filter((q) => !answeredKeys.has(q.key));
}

/** Alasan berhenti yang tidak ada gunanya dijalankan ulang: situs menutup lowongan atau melarang AI. */
const NO_RERUN_REASONS: ReadonlySet<string> = new Set(["closed_posting", "ai_prohibited", "already_applied"]);

/** Ekstensi mendukung situs lowongan ini (portal berakun atau ATS yang dikenal), dan bukan hanya bisa dilamar sendiri. */
export function extensionCanContinue(platform: string | null | undefined, jobUrl: string | null | undefined): boolean {
  const c = classifyJobChannel({ platform, external_url: jobUrl });
  return c.extensionSupported && !c.manualOnly;
}

/**
 * Kartu dengan hasil kirim yang tidak pasti memberi tiga pilihan. Disetujui, agen tidak sedang bekerja, dan salah satu:
 * kirim belum terkonfirmasi, kode keamanan tidak masuk atau ditolak, kedaluwarsa tanpa kejelasan, atau lowongan yang
 * hanya bisa dilamar di luar Applify (LinkedIn, email langsung).
 */
export function offersOutcomeChoice(input: Pick<PanelInput, "stage" | "approvalStatus" | "row" | "now">): boolean {
  if (input.approvalStatus !== "approved") return false;
  if (isAgentApplyBusy(input.row, input.now)) return false;
  switch (input.stage) {
    case "unverified":
    case "fill_yourself":
    case "send_by_email":
    case "expired":
      return true;
    case "needs_action":
      return isCodeTimeout(input.row);
    default:
      return false;
  }
}

/** Urutan tindakan yang digambar OutcomeActions pada satu kartu. Kosong berarti kartu ini punya komponen sendiri (Periksa). */
export function panelActions(input: PanelInput): StatusActionId[] {
  const { stage, row } = input;
  const approved = input.approvalStatus === "approved";
  // Tugas ekstensi yang tidak merespons lebih dari 5 menit tidak dihitung bekerja: pengguna harus punya tindakan.
  const stale = isExtensionJobStale(row, input.now);
  const active = isAgentApplyBusy(row, input.now);
  const url = safeJobUrl(input.jobUrl);
  const out: StatusActionId[] = [];
  const add = (id: StatusActionId, when = true) => {
    if (when && !out.includes(id)) out.push(id);
  };

  switch (stage) {
    case "review":
      return [];
    case "sent":
      add("view_application");
      return out;
    case "rejected":
    case "closed":
      add("reapply");
      return out;
    case "replaced":
      add("view_new_approval");
      return out;
    case "expired":
      if (offersOutcomeChoice(input)) {
        add("confirm_sent");
        add("retry_fresh");
        add("open_form", !!url);
        add("close");
      } else {
        add("reapply");
      }
      return out;
    case "unverified":
      add("confirm_sent", approved && !active);
      add("retry_fresh", approved && !active);
      add("open_form", !!url);
      add("close", approved && !active);
      add("refresh", out.length === 0 || active);
      return out;
    case "fill_yourself":
    case "send_by_email":
      add("confirm_sent", approved && !active);
      add("open_form", !!url);
      add("close", approved && !active);
      add("refresh", out.length === 0 || active);
      return out;
    case "checking":
    case "processing":
      add("refresh");
      add("open_form", !!url);
      return out;
    case "not_started":
      add("rerun", approved && !active);
      add("refresh");
      add("open_form", !!url);
      return out;
    case "test_mode":
      add("open_form", !!url);
      add("close", approved && !active);
      add("refresh", out.length === 0 || active);
      return out;
    case "filled_not_sent": {
      // AgentManualSubmit sudah memberi buka formulir dan coba lagi bila ia tampil; panel hanya menambah yang kurang.
      const manual = manualSubmitState(row);
      add("rerun", approved && !active && !manual?.canRerun && !NO_RERUN_REASONS.has(row?.reason ?? ""));
      add("open_form", !!url && !manual);
      // Pengguna yang mengirim sendiri di situs lowongan perlu menandainya terkirim (UAT 2 Desember 2026, Workable).
      add("confirm_sent", approved && !active);
      add("close", approved && !active);
      add("refresh", out.length === 0);
      return out;
    }
    case "failed_retry": {
      const noRerun = NO_RERUN_REASONS.has(row?.reason ?? "");
      add("rerun", approved && !active && !noRerun);
      add("continue_extension", approved && !active && !noRerun && extensionCanContinue(input.platform, url));
      add("open_form", !!url);
      add("close", approved && !active);
      add("refresh", out.length === 0);
      return out;
    }
    case "needs_action": {
      if (offersOutcomeChoice(input)) {
        add("confirm_sent");
        add("retry_fresh");
        add("open_form", !!url);
        add("close");
        return out;
      }
      // Kode keamanan dan pertanyaan punya formulirnya sendiri; panel tidak menimpanya dengan tombol lain.
      // Log ekstensi lama yang pertanyaannya sudah dijawab tetapi tidak bisa diisi tidak punya formulir lagi: "Lanjutkan di
      // ekstensi" dan "Tutup" muncul (sebelum itu kartunya hanya punya "Buka formulir lowongan").
      const hasOwnForm = awaitingCodeState(row).waiting || questionsWithOwnForm(row, input.answeredKeys).length > 0;
      const manual = manualSubmitState(row);
      const reason = row?.reason ?? "";
      const rerunnable = approved && !active && !hasOwnForm && !manual?.canRerun && !NO_RERUN_REASONS.has(reason);
      const alreadyApplied = reason === "already_applied";
      // Agen mengalihkan pengisian ke ekstensi (Google Form dengan pertanyaan wajib, unggah berkas, login): "Lanjutkan di
      // ekstensi" dan jawaban ada di blok sendiri, tetapi pengguna yang memilih mengirim sendiri tetap perlu "Sudah
      // terkirim" dan "Tutup" (temuan production 27 November 2026: kartu tanpa jalan keluar selain Muat ulang).
      // CAPTCHA tanpa tugas ekstensi (extension_handoff bukan true) sama: hint-nya menyuruh melamar lewat ekstensi atau
      // kirim sendiri lalu tekan Sudah terkirim, jadi tombol itu wajib ada, dan tidak boleh berhenti di Coba lagi saja.
      // Ekstensi tidak merespons (tugas processing tanpa denyut): hint-nya menyebut Sudah terkirim dan Tutup juga.
      const handoff = approved && !active && (isExtensionHandoffRow(row) || reason === "captcha_blocked" || stale);
      // BEKU sejak 2026-12-02 (UAT-009): terbukti di production (kartu ESB menampilkan Sudah terkirim dan Tutup).
      // Tes penjaga: tests/statusActions.test.ts, tests/autoSubmitStopped.test.ts.
      // UAT 2 Des 2026 (Dealls ESB): kartu dengan formulir pertanyaan hanya punya "Simpan jawaban dan jalankan ekstensi
      // lagi". Pengguna yang menjawab dan mengirim langsung di situs lowongan tidak bisa menandai Sudah terkirim atau Tutup,
      // jadi status tidak pernah menjadi terkirim. Pertanyaan terbuka kini tetap memberi kedua tombol itu.
      const questionsOpen = approved && !active && questionsWithOwnForm(row, input.answeredKeys).length > 0;
      add("rerun", rerunnable);
      add("continue_extension", approved && !active && !hasOwnForm && !alreadyApplied && extensionCanContinue(input.platform, url));
      add("open_form", !!url && !manual);
      add("confirm_sent", handoff || questionsOpen);
      add("close", approved && !active && (!hasOwnForm || handoff || questionsOpen));
      add("refresh", out.length === 0 || active);
      return out;
    }
  }
}

/** Semua tahap punya tindakan: dipakai tes penjaga dan dokumen docs/status-actions.md. */
export function allStagesHaveAction(): boolean {
  return (Object.keys(STAGE_ACTIONS) as ApprovalStage[]).every((s) => STAGE_ACTIONS[s].includes(ALWAYS_ACTION[s]));
}

/** Teks pengantar tiga pilihan, menurut keadaannya. */
export const OUTCOME_INTRO: Record<"unverified" | "unverified_captcha" | "unverified_old" | "needs_code" | "expired" | "outside", string> = {
  unverified: "Agen menekan tombol kirim, tetapi halaman konfirmasi tidak terlihat. Cek emailmu atau akunmu di situs lowongan, lalu pilih.",
  // STATUS UAT-016: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat016UnverifiedCards.test.ts) | E2E BELUM
  unverified_captcha: "Agen menekan tombol kirim, lalu portal menampilkan verifikasi keamanan (CAPTCHA). Lamaranmu bisa saja sudah terkirim, bisa juga tertahan di verifikasi itu. Cek emailmu atau akunmu di situs lowongan, lalu pilih. Bila belum terkirim, buka formulir lowongan dan kirim sendiri, atau pilih Belum terkirim, ulangi.",
  unverified_old: "Masa berlaku persetujuan ini sudah habis. Agen sempat menekan tombol kirim, tetapi halaman konfirmasi tidak terlihat, jadi lamaranmu mungkin sudah terkirim, mungkin juga belum. Cek emailmu atau akunmu di situs lowongan, lalu pilih supaya kartu ini selesai.",
  needs_code: "Situs meminta kode keamanan dan kodenya tidak sampai ke agen. Cek emailmu atau akunmu di situs lowongan, lalu pilih.",
  expired: "Masa berlaku persetujuan ini habis dan Applify tidak punya bukti lamaran terkirim. Cek emailmu atau akunmu di situs lowongan, lalu pilih.",
  outside: "Lowongan ini dilamar di luar Applify, jadi Applify tidak bisa melihat hasilnya. Setelah kamu melamar, beri tahu Applify.",
};

export function outcomeIntroKind(stage: ApprovalStage, row: AgentApplyRow | null | undefined): keyof typeof OUTCOME_INTRO {
  if (stage === "unverified") return row?.submit_check_verdict === "captcha_blocked" ? "unverified_captcha" : "unverified";
  // Kartu kirim-belum-terkonfirmasi yang sudah kedaluwarsa lama (approvalTabs.ts, UNVERIFIED_AGE_OUT_MS): hasilnya tetap tidak pasti.
  if (stage === "expired" && row?.log_status === "submit_unverified") return "unverified_old";
  if (stage === "needs_action" && isCodeTimeout(row)) return "needs_code";
  if (stage === "expired") return "expired";
  return "outside";
}

export const EXPIRED_UNAPPROVED_TEXT = `Persetujuan ini tidak kamu setujui sebelum masa berlakunya (${APPROVAL_VALID_TEXT}) habis, jadi tidak ada lamaran yang dikirim. Bila lowongan ini masih kamu minati, ajukan lagi dari halaman Lowongan.`;
export const REJECTED_TEXT = "Kamu menolak persetujuan ini, jadi tidak ada lamaran yang dikirim. Bila berubah pikiran, ajukan lagi dari halaman Lowongan.";

/** Penjelasan satu kalimat untuk tahap riwayat yang tidak punya komponen status agen (persetujuan yang tidak pernah disetujui). */
export function terminalExplanation(stage: ApprovalStage, approvalStatus: string | null | undefined): string | null {
  if (stage === "expired" && approvalStatus !== "approved") return EXPIRED_UNAPPROVED_TEXT;
  if (stage === "rejected") return REJECTED_TEXT;
  return null;
}

export const CONFIRM_SENT_NOTE =
  "Applify mencatat ini sebagai konfirmasi darimu, bukan konfirmasi dari situs lowongan. Lamaran pindah ke Terkirim dan agen tidak akan mengirimnya lagi.";
export const RETRY_FRESH_NOTE =
  "Applify membuat persetujuan baru untuk lowongan ini dan memindahkan yang lama ke Riwayat. Agen baru jalan setelah kamu menyetujuinya. Pastikan lamaran lama memang belum terkirim, supaya tidak terkirim dua kali.";
export const CONFIRM_YES_LABEL: Record<"confirm_sent" | "retry_fresh", string> = {
  confirm_sent: "Ya, sudah terkirim",
  retry_fresh: "Ya, buat persetujuan baru",
};
export const CONFIRM_CANCEL_LABEL = "Batal";
export const OUTCOME_BUSY_LABEL = "Memproses...";

export const OUTCOME_TOAST: Record<"confirm_sent" | "retry_fresh" | "close", string> = {
  confirm_sent: "Tercatat terkirim, atas konfirmasimu. Kartu ada di Riwayat.",
  retry_fresh: "Persetujuan baru dibuat di tab Menunggu. Periksa dan setujui untuk mengulang.",
  close: "Persetujuan ditutup dan dipindah ke Riwayat.",
};

export interface OutcomeFailure {
  /** Sudah selesai di tempat lain (klik ganda, tab lain): bukan galat, cukup memuat ulang. */
  alreadyDone: boolean;
  message: string;
}

/** Galat mark-sent, not-sent, atau close -> pesan untuk pengguna. 409 already_resolved dan already_sent berarti sudah beres. */
export function describeOutcomeError(err: unknown, fallback: string): OutcomeFailure {
  const parsed = parseApiError(err);
  const done = parsed.status === 409 && (parsed.code === "already_resolved" || parsed.code === "already_sent");
  return { alreadyDone: done, message: describeApiError(err, fallback) };
}

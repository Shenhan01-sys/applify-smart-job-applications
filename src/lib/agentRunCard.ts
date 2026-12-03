// STATUS REQ-048: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/agentRunCardReq048.test.ts) | E2E BELUM
/**
 * Tampilan kartu jalan agen ekstensi di /approvals (REQ-040/REQ-048). Sumber: baris `extension_agent_runs` milik
 * pengguna (RLS baca-sendiri). Kartu menjelaskan apa yang ditunggu agen dan, bila agen berhenti, alasannya dengan
 * kalimat jelas, bukan buntu tanpa keterangan.
 */

export interface AgentRunRow {
  id: string;
  status: "running" | "awaiting_user" | "finished";
  outcome: "success" | "partial" | "failed" | "handoff" | null;
  reason: string | null;
  summary: string | null;
  ask_kind: "takeover" | "input" | null;
  ask_message: string | null;
  user_replied_at: string | null;
  input_tokens: number;
  output_tokens: number;
  token_budget: number;
  updated_at?: string | null;
}

export type AgentRunCardView = {
  tone: "info" | "action" | "success" | "warning";
  title: string;
  body: string;
  /** Pesan dari agen (teks model), ditampilkan apa adanya sebagai kutipan. */
  agentMessage: string | null;
  needsInput: boolean;
  canContinue: boolean;
  tokenText: string;
};

export const AGENT_RUN_POLL_MS = 5_000;
export const TAKEOVER_INSTRUCTION =
  "Buka tab lowongan yang sedang diisi. Ketik sendiri password, kode OTP, atau CAPTCHA di sana; Applify tidak pernah mengetik atau menyimpan password. Sesudah selesai, tekan Lanjutkan di kartu ini.";
export const INPUT_INSTRUCTION = "Agen butuh fakta pribadi yang hanya boleh kamu jawab. Jawabanmu dipakai untuk lamaran ini.";

const REASON_TEXT: Record<string, string> = {
  token_budget: "Batas 200.000 token untuk lamaran ini habis.",
  budget: "Batas 60 langkah atau 15 menit kerja agen tercapai.",
  stalled: "Halaman tidak berubah walau agen sudah beberapa kali bertindak.",
  no_effect: "Aksi yang sama tidak berpengaruh pada halaman.",
  errors: "Lima langkah berturut-turut gagal.",
  off_site: "Tab berpindah ke situs di luar lowongan, jadi agen berhenti demi keamanan.",
  user_timeout: "Agen menunggu terlalu lama (15 menit) tanpa jawaban.",
  driver_limit: "Batas langkah ekstensi tercapai.",
  queue_time_limit: "Batas waktu tugas antrean (10 menit) hampir habis, jadi agen berhenti lebih dulu.",
  cancelled: "Jalan agen dihentikan dari ekstensi.",
};

const fmt = (n: number) => Math.max(0, Math.round(n)).toLocaleString("id-ID");

export function tokenText(row: Pick<AgentRunRow, "input_tokens" | "output_tokens" | "token_budget">): string {
  return `Token terpakai ${fmt((row.input_tokens ?? 0) + (row.output_tokens ?? 0))} dari ${fmt(row.token_budget ?? 200_000)}`;
}

export function agentRunCardView(row: AgentRunRow | null | undefined): AgentRunCardView | null {
  if (!row) return null;
  const tokens = tokenText(row);
  if (row.status === "awaiting_user") {
    const replied = Boolean(row.user_replied_at);
    if (row.ask_kind === "input") {
      return {
        tone: "action",
        title: replied ? "Jawaban terkirim, agen melanjutkan" : "Agen butuh jawabanmu",
        body: INPUT_INSTRUCTION,
        agentMessage: row.ask_message,
        needsInput: !replied,
        canContinue: !replied,
        tokenText: tokens,
      };
    }
    return {
      tone: "action",
      title: replied ? "Agen melanjutkan di tab lowongan" : "Agen menunggu kamu di tab lowongan",
      body: TAKEOVER_INSTRUCTION,
      agentMessage: row.ask_message,
      needsInput: false,
      canContinue: !replied,
      tokenText: tokens,
    };
  }
  if (row.status === "running") {
    return { tone: "info", title: "Agen sedang melengkapi formulir", body: "Biarkan tab lowongan terbuka. Agen tidak menekan tombol kirim akhir.", agentMessage: null, needsInput: false, canContinue: false, tokenText: tokens };
  }
  if (row.outcome === "success") {
    return {
      tone: "success",
      title: "Agen selesai melengkapi formulir",
      body: "Periksa isian di tab lowongan. Pengiriman tetap menunggu persetujuanmu.",
      agentMessage: row.summary,
      needsInput: false,
      canContinue: false,
      tokenText: tokens,
    };
  }
  const why = (row.reason && REASON_TEXT[row.reason]) || null;
  return {
    tone: "warning",
    title: row.outcome === "partial" ? "Agen berhenti sebelum formulir lengkap" : "Agen berhenti",
    body: `${why ? `${why} ` : ""}Lengkapi sisanya sendiri di tab lowongan, atau jalankan ulang dari kartu ini.`,
    agentMessage: row.summary,
    needsInput: false,
    canContinue: false,
    tokenText: tokens,
  };
}

/** Jalan yang masih aktif perlu dipantau berkala. */
export function shouldPollAgentRun(row: AgentRunRow | null | undefined): boolean {
  return Boolean(row && row.status !== "finished");
}

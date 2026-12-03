import { useEffect, useId, useState } from "react";
import { Bot, Loader2 } from "lucide-react";
import { AGENT_RUN_POLL_MS, agentRunCardView, shouldPollAgentRun, type AgentRunFormFacts, type AgentRunRow } from "@/lib/agentRunCard";
import { loadLatestAgentRun, replyAgentRun } from "@/services/agentRunService";

// STATUS REQ-048: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/agentRunCardReq048.test.ts) | E2E BELUM
const PRIMARY = "inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[#0A5BE0] px-4 text-sm font-semibold text-white transition hover:bg-[#0256d3] disabled:cursor-not-allowed disabled:opacity-60";
const TONE: Record<string, string> = {
  info: "border-blue-100 bg-blue-50",
  action: "border-amber-200 bg-amber-50",
  success: "border-green-200 bg-green-50",
  warning: "border-orange-200 bg-orange-50",
};

/** Kartu jalan agen ekstensi (REQ-048): apa yang ditunggu agen, tombol Lanjutkan, jawaban fakta pribadi, dan token. */
export default function AgentRunCard({ approvalId, formFacts = null }: { approvalId: string; formFacts?: AgentRunFormFacts | null }) {
  const [row, setRow] = useState<AgentRunRow | null>(null);
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      const next = await loadLatestAgentRun(approvalId).catch(() => null);
      if (!alive) return;
      setRow(next);
      if (shouldPollAgentRun(next)) timer = setTimeout(tick, AGENT_RUN_POLL_MS);
    };
    void tick();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [approvalId, busy]);

  // STATUS UAT-055: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat055ElevenLabsCard.test.ts) | E2E BELUM
  // formFacts = log isian ekstensi untuk persetujuan ini: kolom wajib yang kosong mengalahkan klaim "sudah lengkap" dari model.
  const view = agentRunCardView(row, formFacts);
  if (!row || !view) return null;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await replyAgentRun(row.id, view.needsInput ? answer.trim() : undefined);
      setAnswer("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengirim. Coba lagi.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`mt-3 rounded-lg border-2 p-3 text-sm ${TONE[view.tone]}`} data-testid="agent-run-card">
      <p className="flex items-center gap-1.5 font-semibold">
        <Bot className="h-4 w-4" aria-hidden /> {view.title}
      </p>
      {view.agentMessage && <p className="mt-1 whitespace-pre-line rounded bg-white/70 p-2 text-gray-800">{view.agentMessage}</p>}
      <p className="mt-1 text-gray-700">{view.body}</p>
      {view.needsInput && (
        <div className="mt-2">
          <label htmlFor={inputId} className="block text-xs font-semibold text-gray-700">
            Jawabanmu
          </label>
          <textarea id={inputId} className="mt-1 w-full rounded-lg border-2 border-black/10 p-2" rows={2} maxLength={2000} value={answer} onChange={(e) => setAnswer(e.target.value)} />
        </div>
      )}
      {view.canContinue && (
        <button type="button" className={`${PRIMARY} mt-2`} disabled={busy || (view.needsInput && !answer.trim())} onClick={submit}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {view.needsInput ? "Kirim jawaban" : "Lanjutkan"}
        </button>
      )}
      {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
      <p className="mt-2 text-xs text-gray-500">{view.tokenText}</p>
    </div>
  );
}

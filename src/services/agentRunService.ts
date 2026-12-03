import { supabase } from "@/lib/supabase";
import { automationApi } from "@/services/automationApi";
import type { AgentRunRow } from "@/lib/agentRunCard";

/** Jalan agen terbaru untuk persetujuan ini (RLS: hanya baris milik pengguna). null bila belum ada atau tabel belum ada. */
export async function loadLatestAgentRun(approvalId: string): Promise<AgentRunRow | null> {
  const { data, error } = await supabase
    .from("extension_agent_runs")
    .select("id, status, outcome, reason, summary, ask_kind, ask_message, user_replied_at, input_tokens, output_tokens, token_budget, updated_at")
    .eq("approval_id", approvalId)
    .order("created_at", { ascending: false })
    .limit(1);
  if (error || !Array.isArray(data) || data.length === 0) return null;
  return data[0] as AgentRunRow;
}

export function replyAgentRun(runId: string, reply?: string) {
  return automationApi.replyAgentRun(runId, reply);
}

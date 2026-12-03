// STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/nextStepBar.test.ts, e2e next-step-bar.spec) | E2E BELUM
import { supabase } from "@/lib/supabase";
import { profileService } from "@/services/profileService";
import { needsOnboarding } from "@/lib/onboarding";
import { summarizeApplications, type DashApplication } from "@/lib/dashboardStats";
import type { ChecklistFacts } from "@/lib/onboardingChecklist";

/**
 * Fakta checklist untuk bilah "Langkah berikutnya" (REQ-051). Kuerinya sama dengan Beranda (routes/dashboard.tsx)
 * supaya langkah yang disebut sama dengan checklist di sana. Hanya membaca, dengan sesi pengguna sendiri (RLS).
 * Hasil disimpan sebentar per pengguna supaya pindah halaman tidak selalu membaca ulang database.
 */
const CACHE_MS = 20_000;
let cache: { userId: string; at: number; facts: ChecklistFacts } | null = null;

export function clearChecklistCache(): void {
  cache = null;
}

export async function loadChecklistFacts(userId: string): Promise<ChecklistFacts> {
  if (cache && cache.userId === userId && Date.now() - cache.at < CACHE_MS) return cache.facts;
  const [p, apps, summary, approvedRes] = await Promise.all([
    supabase.from("profiles").select("full_name, resume_url").eq("id", userId).maybeSingle(),
    supabase
      .from("ai_applications")
      .select("id, status, submitted_at, created_at, jobs(title, company)")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(500),
    profileService.getSummary(userId).then((x) => needsOnboarding(x), () => null),
    supabase.from("approval_requests").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("status", "approved"),
  ]);
  if (apps.error) throw new Error(apps.error.message);
  const stats = summarizeApplications((apps.data ?? []) as unknown as DashApplication[]);
  const facts: ChecklistFacts = {
    profileComplete: summary === null ? null : !summary,
    hasResume: p.error ? null : !!(p.data as { resume_url?: string | null } | null)?.resume_url,
    drafts: stats.total,
    approved: approvedRes.error ? null : approvedRes.count ?? 0,
    sent: stats.sent,
  };
  cache = { userId, at: Date.now(), facts };
  return facts;
}

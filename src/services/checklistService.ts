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
// STATUS REQ-053: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/nextStepBar.test.ts, e2e next-step-bar.spec) | E2E BELUM
// Review sesi utama: cache 2 menit, satu permintaan berjalan dipakai bersama (dedupe), dan ai_applications dibaca
// tanpa join lowongan. Cache dibuang (force) oleh NextStepBar saat pengguna meninggalkan halaman tujuan langkahnya.
export const CHECKLIST_CACHE_MS = 120_000;
let cache: { userId: string; at: number; facts: ChecklistFacts } | null = null;
let inflight: { userId: string; promise: Promise<ChecklistFacts> } | null = null;

export function loadChecklistFacts(userId: string, opts: { force?: boolean } = {}): Promise<ChecklistFacts> {
  if (!opts.force && cache && cache.userId === userId && Date.now() - cache.at < CHECKLIST_CACHE_MS) return Promise.resolve(cache.facts);
  if (inflight && inflight.userId === userId) return inflight.promise;
  const promise = readFacts(userId).finally(() => {
    if (inflight?.promise === promise) inflight = null;
  });
  inflight = { userId, promise };
  return promise;
}

async function readFacts(userId: string): Promise<ChecklistFacts> {
  const [p, apps, summary, approvedRes] = await Promise.all([
    supabase.from("profiles").select("resume_url").eq("id", userId).maybeSingle(),
    supabase.from("ai_applications").select("status, submitted_at").eq("user_id", userId).limit(500),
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

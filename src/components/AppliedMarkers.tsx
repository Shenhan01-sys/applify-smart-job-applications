import { Link } from "@tanstack/react-router";
import { AlertTriangle, Building2, CheckCircle2, Clock } from "lucide-react";
import type { AppliedBadge, AppliedView } from "@/lib/appliedStatus";

// STATUS UAT-023: SELESAI | unit+integrasi LOLOS (tests/e2e/jobs-applied.spec.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs: Dexa Group dan Metrodata bertanda sudah dilamar, 7 kartu Dexa lain bertanda perusahaan sama, bukti vault 51) | BEKU: jangan ubah
/**
 * Penanda "sudah dilamar" pada kartu lowongan dan di jendela Lamar dengan AI (UAT-023, REQ-038).
 * Teks dan keadaan dihitung di lib/appliedStatus.ts dari jawaban server; komponen ini hanya menggambarnya.
 */

const TONE_CLASS: Record<AppliedBadge["tone"], string> = {
  sent: "border-emerald-200 bg-emerald-50 text-emerald-900",
  company: "border-amber-300 bg-amber-50 text-amber-900",
  progress: "border-[#0A5BE0]/30 bg-[#0A5BE0]/5 text-[#0A5BE0]",
};

function BadgeIcon({ tone }: { tone: AppliedBadge["tone"] }) {
  const cls = "h-3.5 w-3.5 shrink-0";
  if (tone === "sent") return <CheckCircle2 className={cls} aria-hidden="true" />;
  if (tone === "company") return <Building2 className={cls} aria-hidden="true" />;
  return <Clock className={cls} aria-hidden="true" />;
}

export function AppliedMarkers({ view, onNavigate }: { view: AppliedView; /** Dipanggil saat tautan status diklik (mis. menutup jendela). */ onNavigate?: () => void }) {
  if (view.badges.length === 0 && !view.warning) return null;
  return (
    <div data-testid="applied-markers" className="mt-2 space-y-1.5">
      {view.badges.map((badge) => (
        <div key={badge.tone} data-testid={`applied-badge-${badge.tone}`} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span role="status" className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${TONE_CLASS[badge.tone]}`}>
            <BadgeIcon tone={badge.tone} />
            {badge.text}
          </span>
          {badge.link && (
            <Link
              to={badge.link.to}
              onClick={onNavigate}
              data-testid={`applied-link-${badge.tone}`}
              className="inline-flex min-h-11 items-center text-xs font-semibold text-[#0A5BE0] underline underline-offset-2 hover:text-[#16150F]"
            >
              {badge.link.label}
            </Link>
          )}
          {badge.detail && <span className="basis-full text-xs text-muted-foreground">{badge.detail}</span>}
        </div>
      ))}
      {view.warning && (
        <p role="note" data-testid="applied-warning" className="flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {view.warning}
        </p>
      )}
    </div>
  );
}

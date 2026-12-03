import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { returnTarget, type ReturnSearch } from "@/lib/returnTo";

// STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/returnTo.test.ts, e2e settings.spec) | E2E BELUM
/** Tautan kembali ke halaman asal (lib/returnTo.ts). Tidak tampil bila halaman dibuka langsung dari menu. */
export function ReturnLink({ search, className = "" }: { search: ReturnSearch | null | undefined; className?: string }) {
  const target = returnTarget(search);
  if (!target) return null;
  return (
    <Link
      to={target.to}
      data-testid="return-link"
      className={`inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-[#0A5BE0] hover:underline underline-offset-2 ${className}`}
    >
      <ArrowLeft className="h-4 w-4" aria-hidden="true" /> {target.label}
    </Link>
  );
}

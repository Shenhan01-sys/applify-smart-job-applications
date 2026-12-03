import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { buildChecklist, type Checklist } from "@/lib/onboardingChecklist";
import { nextStepBarState, shouldRefreshChecklist, NEXT_STEP_HIDDEN_PATHS } from "@/lib/nextStepBar";
import { isMockMode } from "@/lib/appConfig";
import { loadChecklistFacts } from "@/services/checklistService";

const HIDDEN_KEY = "applify-next-step-hidden";

// Setiap halaman memasang AppShell sendiri, jadi bilah dipasang ulang tiap pindah halaman: jalur terakhir dan tujuan
// langkah yang tampil disimpan di tingkat modul, bukan di ref komponen.
let lastPath: string | null = null;
let lastStepTo: string | null = null;

function readHidden(): string | null {
  try {
    return window.sessionStorage.getItem(HIDDEN_KEY);
  } catch {
    return null;
  }
}

// STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/nextStepBar.test.ts, e2e next-step-bar.spec) | E2E BELUM
/**
 * Satu baris di atas isi halaman: langkah checklist yang belum selesai dan tombol ke halamannya (lib/nextStepBar.ts).
 * Galat membaca data cukup menyembunyikan bilah; halaman tetap jalan.
 */
// STATUS REQ-053: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/reviewPolish.test.ts) | E2E BELUM (target sentuh 44 px)
export function NextStepBar({ path }: { path: string }) {
  const { user } = useAuth();
  const [checklist, setChecklist] = useState<Checklist | null>(null);
  const [hidden, setHidden] = useState<string | null>(() => (typeof window === "undefined" ? null : readHidden()));
  const skip = !user?.id || isMockMode() || NEXT_STEP_HIDDEN_PATHS.includes(path);

  // Pengguna baru saja meninggalkan halaman tujuan langkah yang tampil (mis. selesai mengunggah CV di Profil):
  // baca ulang supaya bilah tidak tertinggal satu langkah (review REQ-053).
  useEffect(() => {
    if (skip || !user?.id) return;
    const force = shouldRefreshChecklist(lastPath, path, lastStepTo);
    lastPath = path;
    let alive = true;
    loadChecklistFacts(user.id, { force })
      .then((facts) => {
        const next = buildChecklist(facts);
        lastStepTo = next.next?.to ?? null;
        if (alive) setChecklist(next);
      })
      .catch(() => { if (alive) setChecklist(null); });
    return () => { alive = false; };
  }, [user?.id, path, skip]);

  const state = skip ? null : nextStepBarState(checklist, path, hidden);
  if (!state) return null;

  const hide = () => {
    try {
      window.sessionStorage.setItem(HIDDEN_KEY, state.step.id);
    } catch {
      /* tanpa sessionStorage: cukup disembunyikan sampai muat ulang */
    }
    setHidden(state.step.id);
  };

  return (
    <div
      role="region"
      aria-label="Langkah berikutnya"
      data-testid="next-step-bar"
      className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-[#0A5BE0]/20 bg-[#0A5BE0]/[4%] px-3 py-2 text-sm"
    >
      <p className="min-w-0 flex-1 basis-56">
        <span className="text-muted-foreground tabular-nums">Langkah {state.number} dari {state.total}: </span>
        <span className="font-semibold">{state.step.title}</span>
      </p>
      {state.showButton && (
        <Link
          to={state.step.to}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[#0A5BE0] px-3 text-sm font-semibold text-white hover:bg-[#0256d3]"
        >
          {state.step.cta} <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      )}
      <button
        type="button"
        onClick={hide}
        aria-label="Sembunyikan langkah berikutnya"
        className="grid h-11 w-11 place-items-center rounded-lg text-muted-foreground hover:bg-black/[5%]"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

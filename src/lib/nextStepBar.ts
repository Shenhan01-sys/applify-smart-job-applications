// STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/nextStepBar.test.ts) | E2E BELUM
/**
 * Bilah "Langkah berikutnya" di atas setiap halaman aplikasi (REQ-051 Fase 1, 3 Des 2026): satu baris yang
 * menyebut langkah checklist Beranda yang belum selesai, supaya pengguna tidak perlu menebak harus ke menu mana.
 * Sumber langkahnya sama dengan checklist Beranda (lib/onboardingChecklist.ts), jadi keduanya tidak bisa berbeda.
 * Fungsi murni tanpa impor '@/', supaya bisa dites dengan `node --test`.
 */
import type { Checklist, ChecklistStep } from "./onboardingChecklist.ts";

export interface NextStepBarState {
  step: ChecklistStep;
  /** Nomor langkah, mulai 1. */
  number: number;
  total: number;
  /** false bila pengguna sudah berada di halaman tujuan langkah itu: cukup teksnya, tanpa tombol. */
  showButton: boolean;
}

/** Halaman yang tidak menampilkan bilah: Beranda sudah memuat checklist lengkap. */
export const NEXT_STEP_HIDDEN_PATHS: readonly string[] = ["/dashboard"];

function onPath(path: string, to: string): boolean {
  return path === to || path.startsWith(`${to}/`);
}

/**
 * null bila bilah tidak perlu tampil: checklist selesai, langkah berikutnya belum diketahui (data gagal dibaca),
 * halaman Beranda, atau pengguna menyembunyikan langkah yang sama di sesi ini (`hiddenStepId`).
 */
export function nextStepBarState(checklist: Checklist | null, path: string, hiddenStepId: string | null): NextStepBarState | null {
  if (!checklist || checklist.complete || !checklist.next) return null;
  if (NEXT_STEP_HIDDEN_PATHS.some((p) => onPath(path, p))) return null;
  const step = checklist.next;
  if (hiddenStepId === step.id) return null;
  return {
    step,
    number: checklist.steps.findIndex((s) => s.id === step.id) + 1,
    total: checklist.total,
    showButton: !onPath(path, step.to),
  };
}

// STATUS REQ-053: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/nextStepBar.test.ts) | E2E BELUM
/**
 * true bila fakta checklist harus dibaca ulang tanpa cache: pengguna baru meninggalkan halaman tujuan langkah yang
 * tampil (di sanalah langkah itu biasanya diselesaikan, mis. unggah CV di Profil). Review sesi utama REQ-053.
 */
export function shouldRefreshChecklist(previousPath: string | null, path: string, shownStepTo: string | null): boolean {
  if (!previousPath || !shownStepTo || previousPath === path) return false;
  return onPath(previousPath, shownStepTo) && !onPath(path, shownStepTo);
}

/**
 * Helpers for the form answers shown on the approval screen (approval_requests.answers).
 * The backend prepares them from FormAutofillService (backend/services/approval-answers.service.ts)
 * with a confidence 0..1, a needs_review flag and the source of each answer.
 *
 * Plain TypeScript with no imports, so it runs under `node --test` without a bundler.
 */

export const REJECT_REASON_HINT = 'Alasan wajib diisi dulu. Tulis di kolom "Kenapa ditolak?" di atas, lalu tombol Konfirmasi Tolak aktif.';

/** Petunjuk di dekat tombol "Konfirmasi Tolak": tampil selama formulir tolak terbuka dan alasannya masih kosong. */
export function rejectReasonHint(showRejectForm: boolean, reason: string): string | null {
  return showRejectForm && !reason.trim() ? REJECT_REASON_HINT : null;
}

export type ConfidenceLevel = "high" | "medium" | "low";
// STATUS UAT-062: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-04 oleh Claude (kartu persetujuan Manatal Team Online IT Tester (Yogyakarta), jawaban disunting lalu terkirim, persetujuan cd5d59ff, bukti vault 51) | BEKU: jangan ubah
// "user": jawaban yang ditulis atau disunting pengguna sendiri di kartu persetujuan.
export type AnswerSource = "rule" | "profile" | "ai" | "default" | "user";

export interface ApprovalAnswer {
  question: string;
  answer: string;
  /** 0..1 */
  confidence: number;
  needs_review: boolean;
  source?: AnswerSource;
  /** Catatan dari server untuk kartu ini (mis. angka pengalaman di surat berbeda dari profil, BL-017). Kosong bila tidak ada. */
  note?: string;
  /**
   * Mengapa agen menanyakan kartu pribadi yang terikat negara ini untuk lowongan ini (UAT-049), mis. "Ditanya karena lowongan
   * ini di Turkey, sedangkan negaramu Indonesia." Hanya diisi server. Bukan peringatan, jadi tidak memengaruhi needsAttention.
   */
  reason?: string;
}

/** Same cut-offs as the backend: above 0.8 high, 0.5 to 0.8 medium, below 0.5 low. */
export const CONFIDENCE_HIGH_ABOVE = 0.8;
export const CONFIDENCE_LOW_BELOW = 0.5;

export function confidenceLevel(confidence: number): ConfidenceLevel {
  if (!(confidence >= 0)) return "low";
  if (confidence > CONFIDENCE_HIGH_ABOVE) return "high";
  if (confidence < CONFIDENCE_LOW_BELOW) return "low";
  return "medium";
}

export const LEVEL_LABEL: Record<ConfidenceLevel, string> = {
  high: "Tinggi",
  medium: "Sedang",
  low: "Rendah",
};

export const SOURCE_LABEL: Record<AnswerSource, string> = {
  rule: "Dari Pengaturan Agen",
  profile: "Dari Profil",
  ai: "Ditulis AI",
  default: "Belum ada data",
  user: "Ditulis olehmu",
};

/** An answer the user should look at before approving. */
export function needsAttention(a: ApprovalAnswer): boolean {
  return a.needs_review || confidenceLevel(a.confidence) !== "high" || a.answer.trim() === "";
}

export function countNeedingAttention(list: ApprovalAnswer[]): number {
  return list.filter(needsAttention).length;
}

/**
 * Accept whatever the API returned for `answers` (jsonb: array, JSON string, null, rows from before this
 * feature without confidence) and return a clean list. Unknown shapes become an empty list.
 */
export function normalizeAnswers(raw: unknown): ApprovalAnswer[] {
  let value: unknown = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  const out: ApprovalAnswer[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || typeof (item as any).question !== "string") continue;
    const c = Number((item as any).confidence);
    const src = (item as any).source;
    out.push({
      question: (item as any).question,
      answer: String((item as any).answer ?? ""),
      // Older rows have no number: unknown is treated as low, so they get checked.
      confidence: Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : 0,
      needs_review: (item as any).needs_review !== false,
      source: src === "rule" || src === "profile" || src === "ai" || src === "default" || src === "user" ? src : undefined,
      // STATUS BL-017: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/answerNote.test.ts) | E2E BELUM
      ...(typeof (item as any).note === "string" && (item as any).note.trim() ? { note: (item as any).note.trim().slice(0, 600) } : {}),
      // STATUS UAT-049: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/answerReason.test.ts) | E2E BELUM
      ...(typeof (item as any).reason === "string" && (item as any).reason.trim() ? { reason: (item as any).reason.trim().slice(0, 600) } : {}),
    });
  }
  return out;
}

// STATUS UAT-062: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-04 oleh Claude (kartu persetujuan Manatal Team Online IT Tester (Yogyakarta), jawaban disunting lalu terkirim, persetujuan cd5d59ff, bukti vault 51) | BEKU: jangan ubah
/** Batas panjang jawaban yang disunting; sama dengan batas di backend (PATCH /api/approvals/:id/answers). */
export const MAX_ANSWER_EDIT_LENGTH = 4000;

/**
 * Teks pertanyaan kartu yang boleh disunting, dari `editable_questions` pada persetujuan pending (diisi server). Kartu hasil
 * Pengaturan Agen atau Profil tidak ada di daftar itu: dihitung ulang dari sana, jadi tidak disunting di kartu.
 */
export function editableQuestionSet(raw: unknown): Set<string> {
  return new Set(Array.isArray(raw) ? raw.filter((q): q is string => typeof q === "string") : []);
}

/** Kartu yang boleh disunting: hanya yang ada di daftar server. Tanpa daftar, tidak ada tombol Edit. */
export function canEditAnswer(a: ApprovalAnswer, editable: ReadonlySet<string>): boolean {
  return editable.has(a.question);
}

/** Pesan galat untuk teks sunting yang belum boleh disimpan; null bila boleh. */
export function answerDraftError(draft: string): string | null {
  const text = draft.trim();
  if (!text) return "Jawaban tidak boleh kosong.";
  if (text.length > MAX_ANSWER_EDIT_LENGTH) return `Jawaban terlalu panjang (maksimal ${MAX_ANSWER_EDIT_LENGTH.toLocaleString("id-ID")} karakter).`;
  return null;
}

/** Teks sunting yang berbeda dari jawaban tersimpan (spasi di tepi dan akhir baris Windows tidak dihitung). */
export function answerDraftChanged(saved: string, draft: string): boolean {
  const norm = (v: string) => v.replace(/\r\n?/g, "\n").trim();
  return norm(saved) !== norm(draft);
}

/** Kartu tampil dengan keyakinan agen hanya bila bukan tulisan pengguna: untuk teksmu sendiri angka keyakinan tidak berarti. */
export function showsConfidence(a: ApprovalAnswer): boolean {
  return a.source !== "user";
}

/**
 * Daftar jawaban setelah satu kartu disunting, dihitung di layar bila server tidak mengirim daftar terbaru: kartunya jadi
 * tulisan pengguna (source "user", tidak perlu dicek, catatan lama dibuang). Bentuk sama dengan hasil PATCH di server.
 */
export function applyLocalAnswerEdit(raw: unknown, question: string, answer: string): ApprovalAnswer[] {
  return normalizeAnswers(raw).map((a) =>
    a.question === question
      ? (() => {
          const { note: _note, reason: _reason, ...rest } = a;
          return { ...rest, answer: answer.trim(), source: "user" as const, needs_review: false, confidence: 1 };
        })()
      : a,
  );
}

// What each plan really contains, in one place for the pricing page, the landing page and the AI settings tab.
// Only things the code does belong here. Model names follow the code, and tests/planInfo.test.ts checks them
// against it:
//   - supabase/functions/generate-application/index.ts  (draft: FREE_MODELS / PRO_MODELS, chosen by plan)
//   - worker/src/lib/ai.ts                               (form planning: FREE_MODEL / PRO_MODEL + fallbacks + Groq)
//   - backend/services/ai-pipeline.service.ts            (backend AI calls: free chain + Groq, same for every plan)
// Limits follow the code, and there are two of them with different periods:
//   - Lamaran terkirim per HARI: worker/src/lib/quota.ts and backend/services/rate-limit.service.ts (free 10, pro 20,
//     UTC day, reset 00:00 UTC = 07:00 WIB).
//   - Draf AI per BULAN: get_quota_status / consume_monthly_apply (subscriptions.monthly_quota). Free 10, Pro 100
//     (keputusan 26 November 2026). Trigger di database/migrations/DRAFT_2026-11-26_pro_monthly_quota_100.sql mengisi
//     kolom itu dari paket (100 saat jadi Pro, 10 saat turun ke Free); angka di kartu paket diambil dari
//     supabase/functions/_shared/quota.ts, dan tests/planInfo.test.ts mencocokkannya dengan draf SQL itu.
import { FREE_MONTHLY_QUOTA, PRO_MONTHLY_QUOTA } from "./quotaStatus.ts";

/** Golden Window Sniper is not built: there is no job-age detection, alert or early auto-apply in the code. */
export const GOLDEN_WINDOW_LABEL = "Golden Window Sniper (segera hadir)";

export const FREE_FEATURES = [
  `${FREE_MONTHLY_QUOTA} draf AI per bulan (kuota bulanan)`,
  "Hingga 10 lamaran terkirim per hari (batas harian, direset pukul 07.00 WIB)",
  "AI Basic (draf surat memakai model gratis Numes, Gemini, dan OpenRouter; Claude hanya cadangan terakhir)",
  "Surat lamaran standar",
  "Skill radar dasar (untuk bidang teknologi)",
  "Green Career Track (terbuka untuk semua paket)",
  "Human approval",
];

export const PRO_FEATURES = [
  `${PRO_MONTHLY_QUOTA} draf AI per bulan (kuota bulanan)`,
  "Hingga 20 lamaran terkirim per hari (batas harian, direset pukul 07.00 WIB)",
  "AI Premium (draf surat memakai Claude Sonnet 5.5 lebih dulu; Numes dan Gemini 4 menjadi cadangan)",
];

/** Rencana fitur yang belum ada di kode. Ditampilkan terpisah dari daftar paket berbayar, bukan sebagai isi paket. */
export const PLANNED_FEATURES: string[] = [GOLDEN_WINDOW_LABEL];

export interface PlanModel {
  name: string;
  /** Position in the order the system tries them. */
  role: "Utama" | "Cadangan";
  desc: string;
}

export const PLAN_MODELS: Record<"free" | "pro", { models: PlanModel[]; note: string }> = {
  free: {
    models: [
      { name: "GLM 5.3 Flash (Numes)", role: "Utama", desc: "Model gratis dari Numes, dicoba lebih dulu untuk draf surat lamaran" },
      { name: "DeepSeek V4.1 Flash (Numes)", role: "Cadangan", desc: "Model gratis dari Numes, dicoba untuk draf bila GLM 5.3 Flash tidak menjawab" },
      { name: "Gemini 3.5 Flash-Lite", role: "Cadangan", desc: "Cadangan draf bila model Numes tidak tersedia (Google AI Studio)" },
      { name: "Gemma 4 (26B, lalu 31B)", role: "Cadangan", desc: "Model gratis OpenRouter, dicoba sesudah Numes dan Gemini untuk draf, agen pengisi formulir, dan backend" },
      { name: "NVIDIA Nemotron 3 Super", role: "Cadangan", desc: "Model gratis OpenRouter" },
      { name: "Qwen 3.8", role: "Cadangan", desc: "Model gratis OpenRouter untuk agen pengisi formulir dan backend" },
      { name: "Groq (gpt-oss, Qwen)", role: "Cadangan", desc: "Penyedia terpisah, dipakai bila model gratis OpenRouter tidak menjawab" },
      { name: "Claude Haiku 5.5", role: "Cadangan", desc: "Cadangan terakhir (Anthropic), dipakai hanya bila semua model di atas tidak menjawab" },
    ],
    note: "Model yang sedang tidak tersedia dilewati otomatis, lalu sistem beralih ke model berikutnya.",
  },
  pro: {
    models: [
      { name: "Claude Sonnet 5.5", role: "Utama", desc: "Model Anthropic, dicoba lebih dulu untuk draf surat lamaran" },
      { name: "Claude Haiku 5.5", role: "Cadangan", desc: "Model Anthropic, dicoba untuk draf bila Claude Sonnet 5.5 tidak menjawab" },
      { name: "GLM 5.3 Flash (Numes)", role: "Cadangan", desc: "Model dari Numes, dicoba bila kedua model Claude tidak menjawab" },
      { name: "DeepSeek V4.1 Flash (Numes)", role: "Cadangan", desc: "Model dari Numes, dicoba untuk draf bila GLM 5.3 Flash tidak menjawab" },
      { name: "Gemini 4 Hydrogen", role: "Cadangan", desc: "Model Google AI Studio, dicoba bila model Numes tidak menjawab" },
      { name: "Gemini 4 Argon", role: "Cadangan", desc: "Cadangan terakhir untuk draf bila Gemini 4 Hydrogen tidak menjawab" },
    ],
    note: "Model dipilih menurut paketmu; bila satu model sedang tidak tersedia, sistem beralih ke model cadangan. Fitur regenerate surat di layar persetujuan saat ini memakai rangkaian model gratis untuk semua paket.",
  },
};

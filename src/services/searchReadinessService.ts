import { supabase } from "@/lib/supabase";
import { automationApi } from "@/services/automationApi";
import { searchInputMissing } from "@/lib/searchReadiness";
import { hasSavedKeywords } from "@/lib/scanKeywords";

const isMockMode = () => import.meta.env.VITE_MOCK_MODE === "true";

export interface SearchReadiness {
  /** Tidak ada kata kunci tersimpan dan tidak ada jabatan di profil. */
  inputMissing: boolean;
  /** user_automation_settings.search_location ("" bila belum diisi atau tidak terbaca). */
  savedLocation: string;
  /**
   * Ada kata kunci tersimpan di Pengaturan Agen (false bila kosong atau tidak terbaca). Backend memakainya sebelum profil, jadi
   * panel pencarian memakainya untuk menyebut asal kata kunci yang dipakai saat kolom kata kunci kosong (UAT-063).
   */
  savedKeywords: boolean;
}

/**
 * Bahan pencarian pengguna: apakah kata kunci/jabatan ada, dan lokasi yang tersimpan di Pengaturan Agen (dipakai bila kolom kota
 * dikosongkan, UAT-040). Dibaca dengan sesi pengguna sendiri. Best effort: bila salah satu sumber tidak terbaca, petunjuk
 * tidak muncul (inputMissing false, savedLocation kosong) dan pencarian tetap dicoba; backend yang memutuskan.
 */
export async function loadSearchReadiness(): Promise<SearchReadiness> {
  const unknown: SearchReadiness = { inputMissing: false, savedLocation: "", savedKeywords: false };
  if (isMockMode()) return unknown;
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return unknown;
    const [settings, profile] = await Promise.all([
      automationApi.getSettings(),
      supabase.from("profiles").select("current_title").eq("id", user.id).maybeSingle(),
    ]);
    const savedLocation = typeof settings?.search_location === "string" ? settings.search_location.trim() : "";
    // STATUS UAT-063: SELESAI | unit+integrasi LOLOS (tests/scanKeywordsUat063.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: kosong tampil "Kata kunci dari profilmu: Web 3 Developer LLM pipelines Playwright JavaScript", ketik QA tampil "Kata kunci: QA", bukti vault 51) | BEKU: jangan ubah
    const savedKeywords = hasSavedKeywords(settings?.search_keywords);
    if (profile.error) return { inputMissing: false, savedLocation, savedKeywords };
    return {
      inputMissing: searchInputMissing({
        searchKeywords: settings?.search_keywords,
        currentTitle: (profile.data as { current_title?: string | null } | null)?.current_title,
      }),
      savedLocation,
      savedKeywords,
    };
  } catch {
    return unknown;
  }
}

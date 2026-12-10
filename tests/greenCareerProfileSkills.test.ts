// Tes pembaca-source + unit untuk edge function green-career-assessment dan supabase/functions/_shared/green-assessment.ts (buildGeneratePrompts).
// Jalankan: node --test pada file tes ini. Konsep: skill pengguna dibaca dari tabel user_skills (bukan kolom profiles.skills yang tidak ada) lalu disertakan ke prompt model.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: membaca source sebagai teks
import { buildGeneratePrompts } from "../supabase/functions/_shared/green-assessment.ts"; // pembuat prompt sistem dan pengguna untuk asesmen

// Tes: skill dibaca dari user_skills dan masuk ke prompt.
test("UX-P7-11: green-career-assessment membaca skill dari tabel user_skills (bukan kolom profiles.skills yang tidak ada) dan menyertakannya ke prompt", () => {
  const fnSrc = readFileSync( // baca source edge function
    new URL("../supabase/functions/green-career-assessment/index.ts", import.meta.url),
    "utf8",  // wajib: galat pembacaan profil dicatat
  );
  // Tidak boleh lagi memilih kolom `skills` dari `profiles`
  assert.doesNotMatch(fnSrc, /\.from\(["']profiles["']\)\s*\.select\([^)]*\bskills\b/); // dilarang: memilih kolom skills dari profiles
  // Harus membaca `user_skills` dan mencatat galat kueri bila gagal
  assert.match(fnSrc, /\.from\(["']user_skills["']\)\s*\.select\(["']name["']\)/); // wajib: membaca nama skill dari user_skills
  assert.match(fnSrc, /profile_read_failed/);  // wajib: galat profil dicatat
  assert.match(fnSrc, /user_skills_read_failed/); // wajib: galat pembacaan skill dicatat

  const prompts = buildGeneratePrompts(  // susun prompt dengan lowongan dan profil contoh
    {
      title: "ESG Data Analyst",  // lowongan: ESG Data Analyst
      company: "PT Hijau Nusantara",
      description: "Analisis emisi karbon dan laporan keberlanjutan.",
    },
    {  // profil: nama dan jabatan
      full_name: "Siti Rahma",
      current_title: "Data Analyst",
      experience_years: 2,
      skills: ["Python", "SQL", "LCA Carbon Accounting"],
    },
  );
  assert.match(prompts.user, /Python/); // prompt pengguna memuat skill Python
  assert.match(prompts.user, /LCA Carbon Accounting/); // prompt memuat skill LCA Carbon Accounting
});

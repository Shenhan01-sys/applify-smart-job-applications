/*
 * =====================================================================================================
 * profileService.ts : akses data profil pengguna (profil dasar, pengalaman, pendidikan, sertifikasi, proyek, penghargaan, skill, kegiatan)
 * =====================================================================================================
 *
 * PERAN FILE
 * Satu objek layanan (profileService) berisi semua pembacaan dan penulisan data profil di Supabase: ringkasan profil untuk onboarding, profil lengkap untuk halaman
 * Profil, sumber skill untuk skor kecocokan lowongan, dan fungsi tambah, ubah, hapus (CRUD) untuk tujuh tabel. File ini juga mendefinisikan tipe data tiap tabel.
 * Di mode demo (VITE_MOCK_MODE) pembacaan memakai data tiruan.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: src/routes/profile.tsx (getFullProfile dan semua CRUD lewat editor), src/routes/login.tsx dan src/routes/auth.callback.tsx (resolvePostLoginTarget),
 *     src/routes/dashboard.tsx, src/components/AIApplyModal.tsx, src/lib/onboarding.ts dan src/services/checklistService.ts (getSummary), serta halaman Lowongan, Lamaran Saya,
 *     dan Karier Hijau (getSkillSource untuk skor kecocokan). src/services/linkedinImportService.ts memakai fungsi tambah dan ubah untuk impor PDF LinkedIn.
 *   - Memanggil: klien Supabase (src/lib/supabase.ts), data tiruan (src/mocks/mockData.ts), tipe baris form (src/lib/profileForms.ts), aturan onboarding (src/lib/onboarding.ts),
 *     dan penulis pengalaman kerja dengan cadangan kolom notes (src/lib/workExperienceNotesWrite.ts).
 *   - Keamanan: user_id selalu disetel dari sesi login (supabase.auth.getUser), bukan dari masukan, dan RLS (Row Level Security Postgres) membatasi tiap pengguna ke barisnya sendiri.
 *   - Tes: tests/profileForms.test.ts, tests/matchScore.test.ts, tests/linkedinImportWiring.test.ts, tests/stableUser.test.ts, dan lainnya.
 *
 * ANALOGI LARAVEL/MYSQL
 * Seperti kelas Repository/Service dengan banyak model Eloquent: `supabase.from("education").insert({...data, user_id}).select().single()` ~
 * `Education::create([...$data, 'user_id' => auth()->id()])`; `.update(data).eq("id", id)` ~ `Education::where('id', $id)->update($data)`; `.delete().eq("id", id)` ~ `Education::destroy($id)`.
 * `.maybeSingle()` ~ `->first()` (null bila tidak ada), `.single()` ~ `->firstOrFail()`. `select("id", { count: "exact", head: true })` ~ `->count()` (hanya hitung, tidak mengirim baris).
 * `Promise.all` ~ menjalankan beberapa kueri bersamaan lalu menunggu semuanya.
 *
 * DAFTAR ISI
 *   - Tipe        : WorkExperience, Education, Certification, Project, Achievement, UserSkill, EventActivity, FullProfile.
 *   - profileService.getSummary / resolvePostLoginTarget : ringkasan dan tujuan setelah masuk.
 *   - profileService.getFullProfile : delapan pembacaan paralel untuk halaman Profil.
 *   - profileService.getSkillSource : skill dan skills_used untuk skor kecocokan.
 *   - CRUD        : create/update/delete untuk work experience, education, certification, project, achievement, skill, event.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa getFullProfile melempar galat bila salah satu kueri gagal, bukan memberi daftar kosong?
 *   J: Komentar kode: kueri yang gagal tidak boleh terlihat seperti profil kosong; halaman akan menawarkan "tambah" data yang sebenarnya sudah ada. Galat pertama dilempar.
 *   T: Kenapa user_id tidak dikirim dari komponen?
 *   J: Supaya klien tidak bisa menulis data atas nama pengguna lain. Layanan mengambil id dari sesi, dan RLS di database menolak tulis ke baris pengguna lain.
 *   T: Apa gunanya writeWorkExperienceWithNotesFallback?
 *   J: Kolom `notes` pada work_experiences mungkin belum ada di database yang aktif (migrasi belum jalan). Fungsi itu mencoba menulis lengkap dulu; bila galat menyebut kolom notes hilang, menulis ulang tanpa notes
 *      dan mengingat sementara bahwa kolom itu tidak ada.
 *   T: Apa beda getSummary dan getFullProfile?
 *   J: getSummary hanya empat hitungan ringan (nama, jabatan, jumlah skill, pengalaman, pendidikan) untuk keputusan onboarding; getFullProfile mengambil semua baris untuk halaman Profil.
 */

// Klien Supabase untuk browser: `supabase.from("tabel")` memulai kueri ke Postgres lewat REST; `supabase.auth` = autentikasi.
import { supabase } from "@/lib/supabase";
// Profil tiruan lengkap untuk mode demo.
import { mockFullProfile } from "@/mocks/mockData";
// Tipe baris form (hanya tipe, hilang saat build): bentuk data yang dikirim form pengalaman, pendidikan, dan skill.
import type { ExperienceRow, EducationRow, SkillRow } from "@/lib/profileForms";
// postLoginTarget(ringkasan) = memutuskan tujuan setelah masuk (Profil bila perlu dilengkapi, selain itu Beranda); tipe PostLoginTarget dan ProfileSummary = bentuk hasil dan ringkasan.
import { postLoginTarget, type PostLoginTarget, type ProfileSummary } from "@/lib/onboarding";
// Penulis pengalaman kerja yang aman bila kolom `notes` belum ada di database (lihat penjelasan di header).
import { writeWorkExperienceWithNotesFallback } from "@/lib/workExperienceNotesWrite";

// true bila env VITE_MOCK_MODE persis "true" (env Vite berupa teks).
const isMockMode = () => import.meta.env.VITE_MOCK_MODE === "true";

// Tipe di bawah mencerminkan kolom tiap tabel Supabase. Tanda `?` berarti kolom boleh kosong; `Record<string, string>` = objek kunci teks nilai teks.
// ==================== TYPES ====================

// Satu baris tabel work_experiences (pengalaman kerja): perusahaan, jabatan, jenis kerja, tanggal, pencapaian, skill yang dipakai.
export interface WorkExperience {
  id: string;
  user_id: string;
  company_name: string;
  role_title: string;
  employment_type: string;
  location_type: string;
  start_date: string;
  end_date?: string;
  is_current: boolean;
  description?: string;
  achievements: string[];
  skills_used?: string[];
  company_size?: string;
  industry?: string;
  created_at: string;
  updated_at: string;
}

// Satu baris tabel education (pendidikan): institusi, gelar, bidang, tahun, IPK.
export interface Education {
  id: string;
  user_id: string;
  institution: string;
  degree: string;
  field_of_study?: string;
  start_year?: number;
  end_year?: number;
  is_current: boolean;
  gpa?: number;
  max_gpa?: number;
  description?: string;
  created_at: string;
  updated_at: string;
}

// Satu baris tabel certifications (sertifikasi): nama, penerbit, tanggal terbit dan kedaluwarsa, tautan kredensial.
export interface Certification {
  id: string;
  user_id: string;
  name: string;
  issuer: string;
  issue_date?: string;
  expiry_date?: string;
  credential_id?: string;
  credential_url?: string;
  is_verified: boolean;
  category?: string;
  created_at: string;
  updated_at: string;
}

// Satu baris tabel projects (proyek): judul, peran, teknologi, tautan, metrik dampak.
export interface Project {
  id: string;
  user_id: string;
  title: string;
  description?: string;
  role?: string;
  tech_stack?: string[];
  project_url?: string;
  repo_url?: string;
  image_url?: string;
  start_date?: string;
  end_date?: string;
  is_featured: boolean;
  impact_metrics: Record<string, string>;
  created_at: string;
  updated_at: string;
}

// Satu baris tabel achievements (penghargaan dan publikasi).
export interface Achievement {
  id: string;
  user_id: string;
  title: string;
  // Kolom di bawah ini boleh NULL di database (schema.sql: achievements), jadi null sah, bukan hanya undefined.
  description?: string | null;
  category?: string | null;
  issuer?: string | null;
  achievement_date?: string | null;
  url?: string | null;
  is_featured: boolean;
  created_at: string;
  updated_at: string;
}

// Satu baris tabel user_skills: nama skill, kategori, tingkat kemahiran (angka), lama pengalaman, sumber.
export interface UserSkill {
  id: string;
  user_id: string;
  name: string;
  category: string;
  proficiency_level: number;
  years_experience?: number;
  is_verified: boolean;
  source?: string;
  created_at: string;
  updated_at: string;
}

// Satu baris tabel events_activities (kegiatan dan acara): nama, jenis, penyelenggara, peran, tanggal, sertifikat.
export interface EventActivity {
  id: string;
  user_id: string;
  name: string;
  event_type: string;
  organizer?: string;
  role?: string;
  start_date?: string;
  end_date?: string;
  location?: string;
  description?: string;
  certificate_url?: string;
  created_at: string;
  updated_at: string;
}

// Bentuk hasil getFullProfile: satu objek profil dasar dan tujuh daftar baris. `profile: any` = bentuk profil dasar tidak diketatkan.
export interface FullProfile {
  profile: any;
  workExperiences: WorkExperience[];
  education: Education[];
  certifications: Certification[];
  projects: Project[];
  achievements: Achievement[];
  skills: UserSkill[];
  events: EventActivity[];
}

// Objek layanan: kumpulan method async (mengembalikan Promise). Dipanggil sebagai profileService.method(...); method resolvePostLoginTarget memakai `this.getSummary`.
// ==================== SERVICE ====================

export const profileService = {
  // getSummary(userId): ringkasan profil (nama, jabatan, jumlah skill, pengalaman, pendidikan).
  // Langkah: (1) mode demo: hitung dari data tiruan; (2) `count(tabel)` = fungsi kecil pembuat kueri hitung baris milik pengguna (select dengan count exact dan head true = hanya hitung);
  // (3) empat kueri paralel (profil dan tiga hitungan); (4) `find((r) => r.error)` mengambil galat pertama dan melemparnya; (5) rakit ringkasan, `?? ""` dan `?? 0` = nilai cadangan.
  // Padanan SQL: SELECT full_name, current_title FROM profiles WHERE id = :uid; dan SELECT COUNT(*) FROM user_skills (work_experiences, education) WHERE user_id = :uid.
  // Kalau diubah: menghapus pemeriksaan galat membuat profil yang gagal dibaca tampak kosong dan pengguna dipaksa ke halaman Profil.
  /**
   * Ringkasan isi profil (nama, jabatan, jumlah skill, pengalaman, pendidikan) untuk onboarding dan penjaga
   * AI Apply. Galat dilempar: ringkasan yang gagal dibaca tidak boleh terlihat seperti profil kosong.
   */
  async getSummary(userId: string): Promise<ProfileSummary> {
    if (isMockMode()) {
      const m = mockFullProfile;
      return {
        full_name: m.profile.full_name ?? "",
        current_title: m.profile.current_title ?? "",
        skills: m.skills.length,
        experiences: m.workExperiences.length,
        education: m.education.length,
      };
    }
    const count = (table: string) => supabase.from(table).select("id", { count: "exact", head: true }).eq("user_id", userId);
    const [profile, skills, experiences, education] = await Promise.all([
      supabase.from("profiles").select("full_name, current_title").eq("id", userId).maybeSingle(),
      count("user_skills"),
      count("work_experiences"),
      count("education"),
    ]);
    const failed = [profile, skills, experiences, education].find((r) => r.error);
    if (failed?.error) throw new Error(failed.error.message);
    return {
      full_name: profile.data?.full_name ?? "",
      current_title: profile.data?.current_title ?? "",
      skills: skills.count ?? 0,
      experiences: experiences.count ?? 0,
      education: education.count ?? 0,
    };
  },

  // resolvePostLoginTarget(userId): tujuan setelah masuk. Memanggil getSummary; bila gagal, mencatat peringatan dan memakai tujuan untuk ringkasan null (Beranda), supaya pengguna tidak terkunci di luar.
  /** Ke mana pengguna dikirim setelah daftar atau masuk. Gagal membaca profil berarti dashboard, bukan terkunci. */
  async resolvePostLoginTarget(userId: string): Promise<PostLoginTarget> {
    try {
      return postLoginTarget(await this.getSummary(userId));
    } catch (err) {
      console.warn("[onboarding] ringkasan profil tidak terbaca, lanjut ke dashboard:", err);
      return postLoginTarget(null);
    }
  },

  // getFullProfile(userId): profil lengkap untuk halaman Profil. Delapan kueri paralel (profil dan tujuh tabel), tiap tabel diurutkan terbaru dulu menurut kolom tanggalnya.
  // Padanan SQL contoh: SELECT * FROM work_experiences WHERE user_id = :uid ORDER BY start_date DESC. Hasil `results.map((r) => r.data)` diambil bersamaan lewat destructuring array.
  // `profile || {}` dan `x || []` memberi nilai cadangan bila data null. Mode demo mengembalikan profil tiruan (`as unknown as FullProfile` = pemaksaan tipe dua tahap).
  // Fetch full profile
  async getFullProfile(userId: string): Promise<FullProfile> {
    if (isMockMode()) {
      return mockFullProfile as unknown as FullProfile;
    }

    const results = await Promise.all([
      supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
      supabase.from("work_experiences").select("*").eq("user_id", userId).order("start_date", { ascending: false }),
      supabase.from("education").select("*").eq("user_id", userId).order("start_year", { ascending: false }),
      supabase.from("certifications").select("*").eq("user_id", userId).order("issue_date", { ascending: false }),
      supabase.from("projects").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
      supabase.from("achievements").select("*").eq("user_id", userId).order("achievement_date", { ascending: false }),
      supabase.from("user_skills").select("*").eq("user_id", userId).order("proficiency_level", { ascending: false }),
      supabase.from("events_activities").select("*").eq("user_id", userId).order("start_date", { ascending: false }),
    ]);

    // Pemeriksaan galat: `results.find((r) => r.error)` mencari hasil pertama yang punya galat.
    // A failed query must not look like an empty profile: the page would then offer to "add" data that
    // already exists. Surface the first error instead.
    const failed = results.find((r) => r.error);
    if (failed?.error) throw new Error(failed.error.message);

    const [profile, workExperiences, education, certifications, projects, achievements, skills, events] = results.map((r) => r.data) as any[];

    return {
      profile: profile || {},
      workExperiences: workExperiences || [],
      education: education || [],
      certifications: certifications || [],
      projects: projects || [],
      achievements: achievements || [],
      skills: skills || [],
      events: events || [],
    };
  },

  // getSkillSource(userId): bahan skor kecocokan lowongan: nama skill dari user_skills dan kolom skills_used dari work_experiences. Dua kueri paralel, galat dilempar agar
  // "tidak ada skill" tidak pernah ditampilkan untuk profil yang gagal dibaca. Padanan SQL: SELECT name FROM user_skills WHERE user_id = :uid; SELECT skills_used FROM work_experiences WHERE user_id = :uid.
  // Skills for the match score on the job list: user_skills names and work_experiences.skills_used.
  // A failed query throws, so "no skills" is never shown for a profile that could not be read.
  async getSkillSource(userId: string): Promise<{ skills: Array<{ name: string }>; experiences: Array<{ skills_used: unknown }> }> {
    if (isMockMode()) {
      return {
        skills: (mockFullProfile as any).skills ?? [],
        experiences: (mockFullProfile as any).workExperiences ?? [],
      };
    }
    const [s, e] = await Promise.all([
      supabase.from("user_skills").select("name").eq("user_id", userId),
      supabase.from("work_experiences").select("skills_used").eq("user_id", userId),
    ]);
    if (s.error) throw new Error(s.error.message);
    if (e.error) throw new Error(e.error.message);
    return { skills: s.data ?? [], experiences: e.data ?? [] };
  },

  // Pola CRUD yang sama berulang untuk tujuh tabel. create: ambil pengguna login (galat bila tidak ada), lalu tambah baris dengan user_id dari sesi (spread `{ ...data, user_id }` menyalin kolom dan menambahkan user_id),
  // `.select().single()` meminta baris yang baru dibuat dikembalikan. update: ubah baris dengan id tertentu (`.eq("id", id)`). delete: hapus baris dengan id tertentu. Semua mengembalikan hasil { data, error } milik Supabase
  // (galat TIDAK dilempar; pemanggil memeriksa `error`), kecuali pembacaan di atas. Untuk pengalaman kerja, tulisan lewat writeWorkExperienceWithNotesFallback: fungsi pertama menulis lengkap,
  // fungsi kedua menulis tanpa kolom notes bila kolom itu belum ada.
  // Work Experiences CRUD (dengan fallback & cache pra-migrasi saat kolom `notes` belum ada di schema live)
  async createWorkExperience(data: ExperienceRow) {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("Not authenticated");
    return writeWorkExperienceWithNotesFallback(
      data,
      () => supabase.from("work_experiences").insert({ ...data, user_id: user.id }).select().single(),
      (withoutNotes) => supabase.from("work_experiences").insert({ ...withoutNotes, user_id: user.id }).select().single(),
    );
  },
  async updateWorkExperience(id: string, data: Partial<ExperienceRow>) {
    return writeWorkExperienceWithNotesFallback(
      data,
      () => supabase.from("work_experiences").update(data).eq("id", id).select().single(),
      (withoutNotes) => supabase.from("work_experiences").update(withoutNotes).eq("id", id).select().single(),
    );
  },
  async deleteWorkExperience(id: string) {
    return supabase.from("work_experiences").delete().eq("id", id);
  },

  // Pendidikan: sama seperti pola di atas, tanpa fallback.
  // Education CRUD
  async createEducation(data: EducationRow) {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("Not authenticated");
    return supabase.from("education").insert({ ...data, user_id: user.id }).select().single();
  },
  async updateEducation(id: string, data: Partial<EducationRow>) {
    return supabase.from("education").update(data).eq("id", id).select().single();
  },
  async deleteEducation(id: string) {
    return supabase.from("education").delete().eq("id", id);
  },

  // Sertifikasi. Tipe `Omit<Certification, "id" | "user_id" | "created_at" | "updated_at">` = tipe Certification tanpa empat kolom yang diisi server atau sesi.
  // Certifications CRUD
  async createCertification(data: Omit<Certification, "id" | "user_id" | "created_at" | "updated_at">) {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("Not authenticated");
    return supabase.from("certifications").insert({ ...data, user_id: user.id }).select().single();
  },
  async updateCertification(id: string, data: Partial<Certification>) {
    return supabase.from("certifications").update(data).eq("id", id).select().single();
  },
  async deleteCertification(id: string) {
    return supabase.from("certifications").delete().eq("id", id);
  },

  // Proyek.
  // Projects CRUD
  async createProject(data: Omit<Project, "id" | "user_id" | "created_at" | "updated_at">) {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("Not authenticated");
    return supabase.from("projects").insert({ ...data, user_id: user.id }).select().single();
  },
  async updateProject(id: string, data: Partial<Project>) {
    return supabase.from("projects").update(data).eq("id", id).select().single();
  },
  async deleteProject(id: string) {
    return supabase.from("projects").delete().eq("id", id);
  },

  // Penghargaan dan publikasi. Dipakai juga oleh impor PDF LinkedIn.
  // Achievements CRUD
  async createAchievement(data: Omit<Achievement, "id" | "user_id" | "created_at" | "updated_at">) {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("Not authenticated");
    return supabase.from("achievements").insert({ ...data, user_id: user.id }).select().single();
  },
  async updateAchievement(id: string, data: Partial<Achievement>) {
    return supabase.from("achievements").update(data).eq("id", id).select().single();
  },
  async deleteAchievement(id: string) {
    return supabase.from("achievements").delete().eq("id", id);
  },

  // Skill pengguna.
  // Skills CRUD
  async createSkill(data: SkillRow) {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("Not authenticated");
    return supabase.from("user_skills").insert({ ...data, user_id: user.id }).select().single();
  },
  async updateSkill(id: string, data: Partial<SkillRow>) {
    return supabase.from("user_skills").update(data).eq("id", id).select().single();
  },
  async deleteSkill(id: string) {
    return supabase.from("user_skills").delete().eq("id", id);
  },

  // Kegiatan dan acara.
  // Events CRUD
  async createEvent(data: Omit<EventActivity, "id" | "user_id" | "created_at" | "updated_at">) {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("Not authenticated");
    return supabase.from("events_activities").insert({ ...data, user_id: user.id }).select().single();
  },
  async updateEvent(id: string, data: Partial<EventActivity>) {
    return supabase.from("events_activities").update(data).eq("id", id).select().single();
  },
  async deleteEvent(id: string) {
    return supabase.from("events_activities").delete().eq("id", id);
  },
};

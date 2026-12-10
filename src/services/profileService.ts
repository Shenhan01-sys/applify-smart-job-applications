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
  id: string; // id baris
  user_id: string; // id pemilik baris (pengguna)
  company_name: string; // nama perusahaan
  role_title: string; // jabatan
  employment_type: string; // jenis pekerjaan (penuh waktu, magang, dst.)
  location_type: string; // model kerja (lokasi)
  start_date: string; // tanggal mulai (teks tanggal)
  end_date?: string; // tanggal selesai (kosong bila masih bekerja)
  is_current: boolean; // true bila masih bekerja di sini
  description?: string; // deskripsi tugas
  achievements: string[]; // daftar pencapaian (array teks)
  skills_used?: string[]; // daftar skill yang dipakai
  company_size?: string; // ukuran perusahaan
  industry?: string; // industri
  created_at: string; // waktu baris dibuat
  updated_at: string; // waktu baris terakhir diubah
}

// Satu baris tabel education (pendidikan): institusi, gelar, bidang, tahun, IPK.
export interface Education {
  id: string; // id baris
  user_id: string; // id pemilik baris
  institution: string; // nama institusi
  degree: string; // jenjang (S1, S2, dst.)
  field_of_study?: string; // jurusan
  start_year?: number; // tahun masuk
  end_year?: number; // tahun lulus
  is_current: boolean; // true bila masih menempuh
  gpa?: number; // IPK
  max_gpa?: number; // skala IPK maksimum
  description?: string; // keterangan
  created_at: string; // waktu baris dibuat
  updated_at: string; // waktu baris terakhir diubah
}

// Satu baris tabel certifications (sertifikasi): nama, penerbit, tanggal terbit dan kedaluwarsa, tautan kredensial.
export interface Certification {
  id: string; // id baris
  user_id: string; // id pemilik baris
  name: string; // nama sertifikasi
  issuer: string; // penerbit
  issue_date?: string; // tanggal terbit
  expiry_date?: string; // tanggal kedaluwarsa
  credential_id?: string; // nomor kredensial
  credential_url?: string; // tautan verifikasi kredensial
  is_verified: boolean; // true bila sudah diverifikasi
  category?: string; // kategori
  created_at: string; // waktu baris dibuat
  updated_at: string; // waktu baris terakhir diubah
}

// Satu baris tabel projects (proyek): judul, peran, teknologi, tautan, metrik dampak.
export interface Project {
  id: string; // id baris
  user_id: string; // id pemilik baris
  title: string; // judul proyek
  description?: string; // deskripsi
  role?: string; // peran dalam proyek
  tech_stack?: string[]; // daftar teknologi
  project_url?: string; // tautan proyek
  repo_url?: string; // tautan repositori
  image_url?: string; // tautan gambar
  start_date?: string; // tanggal mulai
  end_date?: string; // tanggal selesai
  is_featured: boolean; // true bila ditandai unggulan
  impact_metrics: Record<string, string>; // metrik dampak: pasangan nama dan nilai (Record = objek kunci teks)
  created_at: string; // waktu baris dibuat
  updated_at: string; // waktu baris terakhir diubah
}

// Satu baris tabel achievements (penghargaan dan publikasi).
export interface Achievement {
  id: string; // id baris
  user_id: string; // id pemilik baris
  title: string; // judul penghargaan atau publikasi
  // Kolom di bawah ini boleh NULL di database (schema.sql: achievements), jadi null sah, bukan hanya undefined.
  description?: string | null;
  category?: string | null; // jenis penghargaan
  issuer?: string | null; // penyelenggara atau penerbit
  achievement_date?: string | null; // tanggal perolehan
  url?: string | null; // tautan
  is_featured: boolean; // true bila ditandai unggulan
  created_at: string; // waktu baris dibuat
  updated_at: string; // waktu baris terakhir diubah
}

// Satu baris tabel user_skills: nama skill, kategori, tingkat kemahiran (angka), lama pengalaman, sumber.
export interface UserSkill {
  id: string; // id baris
  user_id: string; // id pemilik baris
  name: string; // nama skill
  category: string; // kategori skill
  proficiency_level: number; // tingkat kemahiran (angka)
  years_experience?: number; // lama memakai dalam tahun
  is_verified: boolean; // true bila diverifikasi
  source?: string; // sumber data (mis. diisi manual atau impor)
  created_at: string; // waktu baris dibuat
  updated_at: string; // waktu baris terakhir diubah
}

// Satu baris tabel events_activities (kegiatan dan acara): nama, jenis, penyelenggara, peran, tanggal, sertifikat.
export interface EventActivity {
  id: string; // id baris
  user_id: string; // id pemilik baris
  name: string; // nama kegiatan
  event_type: string; // jenis kegiatan
  organizer?: string; // penyelenggara
  role?: string; // peran
  start_date?: string; // tanggal mulai
  end_date?: string; // tanggal selesai
  location?: string; // lokasi
  description?: string; // deskripsi
  certificate_url?: string; // tautan sertifikat
  created_at: string; // waktu baris dibuat
  updated_at: string; // waktu baris terakhir diubah
}

// Bentuk hasil getFullProfile: satu objek profil dasar dan tujuh daftar baris. `profile: any` = bentuk profil dasar tidak diketatkan.
export interface FullProfile {
  profile: any; // baris tabel profiles (any = bentuk longgar karena banyak kolom)
  workExperiences: WorkExperience[]; // daftar pengalaman kerja
  education: Education[]; // daftar pendidikan
  certifications: Certification[]; // daftar sertifikasi
  projects: Project[]; // daftar proyek
  achievements: Achievement[]; // daftar penghargaan dan publikasi
  skills: UserSkill[]; // daftar skill
  events: EventActivity[]; // daftar kegiatan dan acara
}

// Objek layanan: kumpulan method async (mengembalikan Promise). Dipanggil sebagai profileService.method(...); method resolvePostLoginTarget memakai `this.getSummary`.
// ==================== SERVICE ====================

// KONSEP: satu objek yang mengumpulkan semua fungsi akses data profil (mirip kelas Repository/Service di Laravel). Setiap fungsi memanggil klien Supabase langsung dari browser; keamanannya dijaga RLS di database (pengguna hanya bisa membaca dan mengubah barisnya sendiri), bukan oleh kode di sini.
// Analogi Eloquent: supabase.from("tabel").select() = Model::query()->get(); .insert() = Model::create(); .update() = $model->update(); .delete() = $model->delete(). Bedanya: ini berjalan di browser, bukan di server.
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
    if (isMockMode()) { // mode demo (VITE_MOCK_MODE): pakai data tiruan, tanpa database
      const m = mockFullProfile; // pintasan nama untuk data tiruan
      return { // kembalikan ringkasan dari data tiruan
        full_name: m.profile.full_name ?? "", // nama lengkap; ?? "" = teks kosong bila null
        current_title: m.profile.current_title ?? "", // jabatan saat ini
        skills: m.skills.length, // jumlah skill = panjang array
        experiences: m.workExperiences.length, // jumlah pengalaman
        education: m.education.length, // jumlah pendidikan
      };
    }
    // Pembuat kueri hitung. Padanan SQL: SELECT COUNT(*) FROM <tabel> WHERE user_id = :userId. { count: "exact", head: true } = minta jumlah baris saja tanpa mengirim isi baris (hemat data). Cara lain yang hasilnya sama: ambil semua baris lalu hitung .length (boros), atau fungsi database (rpc).
    const count = (table: string) => supabase.from(table).select("id", { count: "exact", head: true }).eq("user_id", userId);
    // Promise.all menjalankan empat kueri SEKALIGUS (paralel) dan menunggu semuanya selesai. Cara lain yang hasilnya sama: empat await berurutan (hasil sama tetapi lebih lambat, empat kali tunggu). Kalau diubah: tanpa Promise.all total waktu kira-kira dijumlahkan, bukan yang terlama saja.
    const [profile, skills, experiences, education] = await Promise.all([
      supabase.from("profiles").select("full_name, current_title").eq("id", userId).maybeSingle(), // kueri 1: SELECT full_name, current_title FROM profiles WHERE id = :userId; maybeSingle = null bila baris tidak ada
      count("user_skills"), // kueri 2: hitung skill pengguna
      count("work_experiences"), // kueri 3: hitung pengalaman kerja
      count("education"), // kueri 4: hitung pendidikan
    ]);
    const failed = [profile, skills, experiences, education].find((r) => r.error); // cari hasil pertama yang berisi galat (find mengembalikan elemen pertama yang cocok atau undefined)
    if (failed?.error) throw new Error(failed.error.message); // ada galat: lempar, supaya ringkasan gagal tidak tampak seperti profil kosong
    return { // kembalikan ringkasan
      full_name: profile.data?.full_name ?? "", // nama, atau "" bila profil belum ada
      current_title: profile.data?.current_title ?? "", // jabatan, atau ""
      skills: skills.count ?? 0, // jumlah skill; ?? 0 bila count null
      experiences: experiences.count ?? 0, // jumlah pengalaman
      education: education.count ?? 0, // jumlah pendidikan
    };
  },

  // resolvePostLoginTarget(userId): tujuan setelah masuk. Memanggil getSummary; bila gagal, mencatat peringatan dan memakai tujuan untuk ringkasan null (Beranda), supaya pengguna tidak terkunci di luar.
  /** Ke mana pengguna dikirim setelah daftar atau masuk. Gagal membaca profil berarti dashboard, bukan terkunci. */
  async resolvePostLoginTarget(userId: string): Promise<PostLoginTarget> {
    try { // membaca ringkasan bisa gagal
      return postLoginTarget(await this.getSummary(userId)); // hitung tujuan sesudah login dari ringkasan (perlu onboarding -> /profile?welcome=1, selain itu /dashboard)
    } catch (err) { // galat apa pun ditangkap supaya login tidak macet
      console.warn("[onboarding] ringkasan profil tidak terbaca, lanjut ke dashboard:", err); // catat peringatan di konsol untuk pengembang
      return postLoginTarget(null); // tanpa ringkasan (null): tujuan bawaan /dashboard
    }
  },

  // getFullProfile(userId): profil lengkap untuk halaman Profil. Delapan kueri paralel (profil dan tujuh tabel), tiap tabel diurutkan terbaru dulu menurut kolom tanggalnya.
  // Padanan SQL contoh: SELECT * FROM work_experiences WHERE user_id = :uid ORDER BY start_date DESC. Hasil `results.map((r) => r.data)` diambil bersamaan lewat destructuring array.
  // `profile || {}` dan `x || []` memberi nilai cadangan bila data null. Mode demo mengembalikan profil tiruan (`as unknown as FullProfile` = pemaksaan tipe dua tahap).
  // Fetch full profile
  async getFullProfile(userId: string): Promise<FullProfile> {
    if (isMockMode()) { // mode demo
      return mockFullProfile as unknown as FullProfile; // kembalikan profil tiruan; as unknown as = paksa tipe karena bentuk data tiruan tidak persis sama
    }

    // Delapan kueri paralel. Padanan SQL: SELECT * FROM <tabel> WHERE user_id = :userId ORDER BY <kolom> DESC, untuk tiap tabel. .order(kolom, { ascending: false }) = ORDER BY kolom DESC (terbaru dulu). Cara lain yang hasilnya sama: satu fungsi database (rpc) yang menggabungkan semua tabel (satu kali jalan, tetapi logika pindah ke SQL).
    // Kalau diubah: menghapus .eq("user_id", userId) membuat bergantung pada RLS saja (aman di production, tetapi kode jadi tidak jelas maksudnya); mengubah ascending menjadi true membalik urutan daftar di layar.
    const results = await Promise.all([
      supabase.from("profiles").select("*").eq("id", userId).maybeSingle(), // profil: SELECT * FROM profiles WHERE id = :userId (satu baris atau null)
      supabase.from("work_experiences").select("*").eq("user_id", userId).order("start_date", { ascending: false }), // pengalaman kerja, terbaru dulu menurut start_date
      supabase.from("education").select("*").eq("user_id", userId).order("start_year", { ascending: false }), // pendidikan, terbaru dulu menurut start_year
      supabase.from("certifications").select("*").eq("user_id", userId).order("issue_date", { ascending: false }), // sertifikasi, terbaru dulu menurut issue_date
      supabase.from("projects").select("*").eq("user_id", userId).order("created_at", { ascending: false }), // proyek, terbaru dibuat dulu
      supabase.from("achievements").select("*").eq("user_id", userId).order("achievement_date", { ascending: false }), // penghargaan, terbaru dulu menurut achievement_date
      supabase.from("user_skills").select("*").eq("user_id", userId).order("proficiency_level", { ascending: false }), // skill, kemahiran tertinggi dulu
      supabase.from("events_activities").select("*").eq("user_id", userId).order("start_date", { ascending: false }), // kegiatan dan acara, terbaru dulu
    ]);

    // Pemeriksaan galat: `results.find((r) => r.error)` mencari hasil pertama yang punya galat.
    // A failed query must not look like an empty profile: the page would then offer to "add" data that
    // already exists. Surface the first error instead.
    const failed = results.find((r) => r.error);
    if (failed?.error) throw new Error(failed.error.message); // ada galat di salah satu kueri: lempar

    const [profile, workExperiences, education, certifications, projects, achievements, skills, events] = results.map((r) => r.data) as any[]; // ambil isi (data) tiap hasil secara berurutan lalu bongkar ke delapan variabel (destructuring)

    return { // kembalikan bentuk FullProfile
      profile: profile || {}, // profil, atau objek kosong bila belum ada
      workExperiences: workExperiences || [], // || [] = array kosong bila data null
      education: education || [], // pendidikan
      certifications: certifications || [], // sertifikasi
      projects: projects || [], // proyek
      achievements: achievements || [], // penghargaan
      skills: skills || [], // skill
      events: events || [], // kegiatan
    };
  },

  // getSkillSource(userId): bahan skor kecocokan lowongan: nama skill dari user_skills dan kolom skills_used dari work_experiences. Dua kueri paralel, galat dilempar agar
  // "tidak ada skill" tidak pernah ditampilkan untuk profil yang gagal dibaca. Padanan SQL: SELECT name FROM user_skills WHERE user_id = :uid; SELECT skills_used FROM work_experiences WHERE user_id = :uid.
  // Skills for the match score on the job list: user_skills names and work_experiences.skills_used.
  // A failed query throws, so "no skills" is never shown for a profile that could not be read.
  async getSkillSource(userId: string): Promise<{ skills: Array<{ name: string }>; experiences: Array<{ skills_used: unknown }> }> {
    if (isMockMode()) { // mode demo
      return { // kembalikan data tiruan
        skills: (mockFullProfile as any).skills ?? [], // daftar skill tiruan
        experiences: (mockFullProfile as any).workExperiences ?? [], // daftar pengalaman tiruan
      };
    }
    // Dua kueri paralel. Padanan SQL: SELECT name FROM user_skills WHERE user_id = :userId; dan SELECT skills_used FROM work_experiences WHERE user_id = :userId. Hanya kolom yang perlu diambil (bukan select *) supaya data yang dikirim kecil.
    const [s, e] = await Promise.all([
      supabase.from("user_skills").select("name").eq("user_id", userId), // kueri nama skill
      supabase.from("work_experiences").select("skills_used").eq("user_id", userId), // kueri kolom skills_used tiap pengalaman
    ]);
    if (s.error) throw new Error(s.error.message); // galat kueri skill: lempar
    if (e.error) throw new Error(e.error.message); // galat kueri pengalaman: lempar
    return { skills: s.data ?? [], experiences: e.data ?? [] }; // kembalikan keduanya; ?? [] bila data null
  },

  // Pola CRUD yang sama berulang untuk tujuh tabel. create: ambil pengguna login (galat bila tidak ada), lalu tambah baris dengan user_id dari sesi (spread `{ ...data, user_id }` menyalin kolom dan menambahkan user_id),
  // `.select().single()` meminta baris yang baru dibuat dikembalikan. update: ubah baris dengan id tertentu (`.eq("id", id)`). delete: hapus baris dengan id tertentu. Semua mengembalikan hasil { data, error } milik Supabase
  // (galat TIDAK dilempar; pemanggil memeriksa `error`), kecuali pembacaan di atas. Untuk pengalaman kerja, tulisan lewat writeWorkExperienceWithNotesFallback: fungsi pertama menulis lengkap,
  // fungsi kedua menulis tanpa kolom notes bila kolom itu belum ada.
  // Work Experiences CRUD (dengan fallback & cache pra-migrasi saat kolom `notes` belum ada di schema live)
  async createWorkExperience(data: ExperienceRow) {
    const { data: { user } } = await supabase.auth.getUser(); // ambil pengguna yang sedang login dari sesi Supabase; destructuring bersarang { data: { user } }
    if (!user) throw new Error("Not authenticated"); // tanpa login tidak boleh menulis: lempar galat
    // Fungsi pembungkus: mencoba menulis; bila kolom notes belum ada di database, mengulang tanpa kolom itu (writeWorkExperienceWithNotesFallback, src/lib/workExperienceNotesWrite.ts).
    // Padanan SQL: INSERT INTO work_experiences (...kolom form..., user_id) VALUES (...) RETURNING *. { ...data, user_id: user.id } = salin semua isian form lalu tambahkan pemilik dari sesi (pemanggil tidak bisa memalsukan pemilik). .select().single() = RETURNING * dan minta satu baris.
    // Padanan Eloquent: $request->user()->workExperiences()->create($data). Kalau diubah: tanpa user_id baris ditolak oleh RLS atau kolom NOT NULL; tanpa .select().single() hasilnya tidak berisi baris baru.
    return writeWorkExperienceWithNotesFallback(
      data, // isian form yang sudah divalidasi
      () => supabase.from("work_experiences").insert({ ...data, user_id: user.id }).select().single(), // percobaan pertama: sisipkan dengan kolom notes
      (withoutNotes) => supabase.from("work_experiences").insert({ ...withoutNotes, user_id: user.id }).select().single(), // percobaan cadangan: sisipkan tanpa kolom notes
    );
  },
  async updateWorkExperience(id: string, data: Partial<ExperienceRow>) {
    // Padanan SQL: UPDATE work_experiences SET <kolom yang berubah> WHERE id = :id RETURNING *. Padanan Eloquent: WorkExperience::findOrFail($id)->update($data). Kalau diubah: menghapus .eq("id", id) membuat UPDATE mengenai semua baris yang boleh dilihat pengguna (dilindungi RLS, tetapi tetap salah).
    return writeWorkExperienceWithNotesFallback(
      data, // isian yang berubah (Partial = sebagian kolom)
      () => supabase.from("work_experiences").update(data).eq("id", id).select().single(), // percobaan pertama dengan kolom notes
      (withoutNotes) => supabase.from("work_experiences").update(withoutNotes).eq("id", id).select().single(), // percobaan cadangan tanpa kolom notes
    );
  },
  async deleteWorkExperience(id: string) {
    return supabase.from("work_experiences").delete().eq("id", id); // Padanan SQL: DELETE FROM work_experiences WHERE id = :id. Padanan Eloquent: WorkExperience::findOrFail($id)->delete(). Hasil berisi { error } bila gagal; pemanggil yang memeriksa.
  },

  // Pendidikan: sama seperti pola di atas, tanpa fallback.
  // Education CRUD
  async createEducation(data: EducationRow) {
    const { data: { user } } = await supabase.auth.getUser(); // pengguna login dari sesi
    if (!user) throw new Error("Not authenticated"); // tanpa login tidak boleh menulis
    return supabase.from("education").insert({ ...data, user_id: user.id }).select().single(); // Padanan SQL: INSERT INTO education (..., user_id) VALUES (...) RETURNING *. Pola sama dengan createWorkExperience.
  },
  async updateEducation(id: string, data: Partial<EducationRow>) {
    return supabase.from("education").update(data).eq("id", id).select().single(); // Padanan SQL: UPDATE education SET ... WHERE id = :id RETURNING *
  },
  async deleteEducation(id: string) {
    return supabase.from("education").delete().eq("id", id); // Padanan SQL: DELETE FROM education WHERE id = :id
  },

  // Sertifikasi. Tipe `Omit<Certification, "id" | "user_id" | "created_at" | "updated_at">` = tipe Certification tanpa empat kolom yang diisi server atau sesi.
  // Certifications CRUD
  async createCertification(data: Omit<Certification, "id" | "user_id" | "created_at" | "updated_at">) {
    const { data: { user } } = await supabase.auth.getUser(); // pengguna login dari sesi
    if (!user) throw new Error("Not authenticated"); // tanpa login tidak boleh menulis
    return supabase.from("certifications").insert({ ...data, user_id: user.id }).select().single(); // Padanan SQL: INSERT INTO certifications (..., user_id) VALUES (...) RETURNING *
  },
  async updateCertification(id: string, data: Partial<Certification>) {
    return supabase.from("certifications").update(data).eq("id", id).select().single(); // Padanan SQL: UPDATE certifications SET ... WHERE id = :id RETURNING *
  },
  async deleteCertification(id: string) {
    return supabase.from("certifications").delete().eq("id", id); // Padanan SQL: DELETE FROM certifications WHERE id = :id
  },

  // Proyek.
  // Projects CRUD
  async createProject(data: Omit<Project, "id" | "user_id" | "created_at" | "updated_at">) {
    const { data: { user } } = await supabase.auth.getUser(); // pengguna login dari sesi
    if (!user) throw new Error("Not authenticated"); // tanpa login tidak boleh menulis
    return supabase.from("projects").insert({ ...data, user_id: user.id }).select().single(); // Padanan SQL: INSERT INTO projects (..., user_id) VALUES (...) RETURNING *
  },
  async updateProject(id: string, data: Partial<Project>) {
    return supabase.from("projects").update(data).eq("id", id).select().single(); // Padanan SQL: UPDATE projects SET ... WHERE id = :id RETURNING *
  },
  async deleteProject(id: string) {
    return supabase.from("projects").delete().eq("id", id); // Padanan SQL: DELETE FROM projects WHERE id = :id
  },

  // Penghargaan dan publikasi. Dipakai juga oleh impor PDF LinkedIn.
  // Achievements CRUD
  async createAchievement(data: Omit<Achievement, "id" | "user_id" | "created_at" | "updated_at">) {
    const { data: { user } } = await supabase.auth.getUser(); // pengguna login dari sesi
    if (!user) throw new Error("Not authenticated"); // tanpa login tidak boleh menulis
    return supabase.from("achievements").insert({ ...data, user_id: user.id }).select().single(); // Padanan SQL: INSERT INTO achievements (..., user_id) VALUES (...) RETURNING *
  },
  async updateAchievement(id: string, data: Partial<Achievement>) {
    return supabase.from("achievements").update(data).eq("id", id).select().single(); // Padanan SQL: UPDATE achievements SET ... WHERE id = :id RETURNING *
  },
  async deleteAchievement(id: string) {
    return supabase.from("achievements").delete().eq("id", id); // Padanan SQL: DELETE FROM achievements WHERE id = :id
  },

  // Skill pengguna.
  // Skills CRUD
  async createSkill(data: SkillRow) {
    const { data: { user } } = await supabase.auth.getUser(); // pengguna login dari sesi
    if (!user) throw new Error("Not authenticated"); // tanpa login tidak boleh menulis
    return supabase.from("user_skills").insert({ ...data, user_id: user.id }).select().single(); // Padanan SQL: INSERT INTO user_skills (..., user_id) VALUES (...) RETURNING *
  },
  async updateSkill(id: string, data: Partial<SkillRow>) {
    return supabase.from("user_skills").update(data).eq("id", id).select().single(); // Padanan SQL: UPDATE user_skills SET ... WHERE id = :id RETURNING *
  },
  async deleteSkill(id: string) {
    return supabase.from("user_skills").delete().eq("id", id); // Padanan SQL: DELETE FROM user_skills WHERE id = :id
  },

  // Kegiatan dan acara.
  // Events CRUD
  async createEvent(data: Omit<EventActivity, "id" | "user_id" | "created_at" | "updated_at">) {
    const { data: { user } } = await supabase.auth.getUser(); // pengguna login dari sesi
    if (!user) throw new Error("Not authenticated"); // tanpa login tidak boleh menulis
    return supabase.from("events_activities").insert({ ...data, user_id: user.id }).select().single(); // Padanan SQL: INSERT INTO events_activities (..., user_id) VALUES (...) RETURNING *
  },
  async updateEvent(id: string, data: Partial<EventActivity>) {
    return supabase.from("events_activities").update(data).eq("id", id).select().single(); // Padanan SQL: UPDATE events_activities SET ... WHERE id = :id RETURNING *
  },
  async deleteEvent(id: string) {
    return supabase.from("events_activities").delete().eq("id", id); // Padanan SQL: DELETE FROM events_activities WHERE id = :id
  },
};

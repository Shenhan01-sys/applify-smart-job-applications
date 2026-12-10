/**
 * profileForms.ts : pemetaan formulir <-> database dan validasi untuk editor Profil (pengalaman kerja, pendidikan, skill, penghargaan dan publikasi, serta data dasar).
 *
 * PERAN
 * Isian formulir di layar selalu berupa teks (nilai input HTML), sedangkan kolom database bertipe: tanggal, bilangan bulat, desimal, jsonb. File ini menjembatani keduanya:
 * 1. `*ToForm` mengubah baris database menjadi isian formulir (untuk mengedit baris yang sudah ada).
 * 2. `validate*`, `check*`, dan `buildProfileRow` memeriksa isian, lalu menghasilkan baris tulis siap simpan atau peta galat per kolom dengan pesan berbahasa Indonesia.
 * 3. Pembantu tampil dan urut (`formatMonthYear`, `sort*`, `profileGaps`, dan teks tetap).
 * Nama kolom mengikuti database/schema.sql (`work_experiences`, `education`, `user_skills`, `achievements`, `profiles`). Berkas ini TypeScript murni tanpa impor, jadi bisa dijalankan `node --test` tanpa bundler.
 *
 * POSISI DI ALUR APPLIFY
 * - Formulir di `src/components/profile/ProfileEditors.tsx` dan `src/routes/profile.tsx` memanggil validator ini sebelum menyimpan; `src/services/profileService.ts` menulis baris hasilnya ke Supabase.
 * - `src/lib/linkedinImport.ts` memakai validator yang sama untuk baris hasil impor PDF, dan meneruskan sebagian ekspor ini (aturan satu sumber).
 * - `src/lib/onboarding.ts` memakai teks dan pemeriksa kelengkapan profil.
 * - Edge Function pembuat draf lamaran membaca skill dan tiga pengalaman terbaru dari tabel yang sama.
 * - Tes penjaga: `tests/profileForms.test.ts`, `tests/profileOnboarding.test.ts`, `tests/achievementEditor.test.ts`.
 *
 * ANALOGI LARAVEL / MYSQL
 * Mirip `FormRequest` Laravel: `validate*` setara `rules()` + `validated()`, sedangkan `*ToForm` setara accessor model. Bedanya, fungsi di sini tidak melempar exception; hasilnya tipe gabungan `{ ok: true, row }` atau `{ ok: false, errors }`, sehingga TypeScript memaksa pemanggil memeriksa `ok` sebelum memakai `row`. Kolom `jsonb` (achievements, skills_used) di MySQL setara kolom `JSON`.
 *
 * DAFTAR ISI
 * - Pembantu bersama: `FieldErrors`, `ValidationResult`, `LIMITS`, `parseDecimal`, `parseYear`, `toDbDate`, `toMonthInput`, `formatMonthYear`, `splitLines`, `splitList`, `normalizeAchievements`, `normalizeStringList`.
 * - Pengalaman kerja: `ExperienceForm`, `ExperienceRow`, `experienceToForm`, `validateExperience`, `sortExperiences`.
 * - Pendidikan: `EducationForm`, `EducationRow`, `educationToForm`, `validateEducation`, `sortEducation`.
 * - Skill: `SkillForm`, `SkillRow`, `skillToForm`, `validateSkill`, `sortSkills`.
 * - Penghargaan dan publikasi: `checkAchievement`, `validateAchievement`, `validateAchievementForm`, `achievementToForm`, `sortAchievements`.
 * - Profil dasar dan kelengkapan: `buildProfileRow`, `profileGaps`, `saveFailureMessage`, `saveHintFor`, teks `TITLE_*` dan `FINISHED_*`.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa validasi ditulis di frontend?"
 *    Jawab: supaya pengguna langsung melihat pesan per kolom tanpa menunggu server. Validasi ini bukan satu-satunya penjaga; database tetap punya batas sendiri. Hasil bertipe gabungan (`ok`) membuat kode pemanggil tidak bisa lupa memeriksa galat.
 * 2. "Bagaimana tanggal 'Juni 2023' dari kolom bulan disimpan?"
 *    Jawab: input bulan menghasilkan "2023-06"; `toDbDate` mengubahnya ke "2023-06-01" (kolom bertipe date) dan menolak tanggal mustahil seperti 31 Februari.
 * 3. "Kenapa IPK boleh ditulis 3,75?"
 *    Jawab: pengguna Indonesia memakai koma desimal; `parseDecimal` menerima koma maupun titik, dan IPK harus berpasangan dengan skalanya.
 * 4. "Bagaimana data contoh lama yang bentuknya objek tidak merusak halaman?"
 *    Jawab: `normalizeAchievements` menerima teks biasa dan objek `{ title, detail }`, dan mengembalikan daftar teks, sehingga elemen objek tidak pernah dirender langsung.
 */
/**
 * Form <-> database mapping and validation for the profile editors (work experience, education, skills).
 * Column names and types follow database/schema.sql (work_experiences, education, user_skills); the draft
 * Edge Function reads skills and the three most recent work experiences from those tables.
 *
 * Plain TypeScript with no imports, so it runs under `node --test` without a bundler.
 */

// ---------------------------------------------------------------------------------------------
// Shared
// ---------------------------------------------------------------------------------------------

/**
 * Peta galat per kolom formulir. `keyof F` = nama-nama kolom tipe `F`; `Record<K, string>` = objek kunci K bernilai teks; `Partial` membuat semua kunci opsional, jadi hanya kolom yang salah yang punya pesan.
 */
export type FieldErrors<F> = Partial<Record<keyof F, string>>;
/**
 * Hasil validasi: `{ ok: true, row }` (baris siap simpan bertipe `R`) atau `{ ok: false, errors }` (galat per kolom formulir `F`). Tipe gabungan yang dibedakan oleh `ok`: setelah `if (r.ok)`, TypeScript tahu `row` ada.
 */
export type ValidationResult<F, R> = { ok: true; row: R } | { ok: false; errors: FieldErrors<F> };

/**
 * Batas panjang yang dipakai validator: nama (120), teks panjang (2000), teks pendek (100), nama skill (60), butir daftar (200), jumlah pencapaian (10), jumlah skill terpakai (20), panjang tiap skill terpakai (40). `as const` membuat nilainya literal dan hanya-baca.
 */
export const LIMITS = {
  name: 120,
  longText: 2000,
  shortText: 100,
  skillName: 60,
  listItem: 200,
  maxAchievements: 10,
  maxSkillsUsed: 20,
  skillUsedLength: 40,
} as const;

// Merapikan masukan apa pun: teks di-`trim`, selain teks menjadi "". Dipakai di hampir semua fungsi supaya null atau angka tidak menyebabkan galat.
const trim = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/**
 * Membaca bilangan desimal dari isian: "3,75" dan "3.75" sama-sama 3.75. Langkah: bila sudah angka, terima asal terbatas; bila teks, ganti koma pertama dengan titik (`replace(",", ".")`), lalu regex `/^\d+(\.\d+)?$/` (digit, opsional titik dan digit; tidak menerima ".5", "3.", atau tanda minus). Selain itu undefined.
 */
/** "3,75" and "3.75" both become 3.75. Anything else (empty, text, Infinity) becomes undefined. */
export function parseDecimal(raw: unknown): number | undefined {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : undefined;
  const s = trim(raw).replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(s)) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Membaca tahun empat digit (regex `/^\d{4}$/`) dari angka atau teks; selain itu undefined.
 */
/** A four digit year, or undefined. */
export function parseYear(raw: unknown): number | undefined {
  const s = typeof raw === "number" ? String(raw) : trim(raw);
  return /^\d{4}$/.test(s) ? Number(s) : undefined;
}

// Regex bulan: tahun 4 digit, tanda minus, bulan 01 sampai 12, dan hari opsional 01 sampai 31 (`(?:...)?` = kelompok tanpa penangkapan yang boleh tidak ada). Mencocokkan "2023-06" dan "2023-06-15".
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])(?:-(0[1-9]|[12]\d|3[01]))?$/;

/**
 * Mengubah isian bulan menjadi tanggal database: "2023-06" atau "2023-06-15" menjadi "2023-06-01" (tanggal selalu 1). Tak valid -> undefined.
 *
 * Langkah: cocokkan regex; bila ada hari, bangun tanggal UTC dan periksa bulannya tidak bergeser (`Date.UTC` menggulirkan 31 Februari menjadi Maret, sehingga bulan berbeda dan ditolak); kembalikan "tahun-bulan-01". Destrukturisasi `const [, y, mo, d] = m` melewati elemen pertama (kecocokan penuh).
 */
/** "2023-06" or "2023-06-15" -> "2023-06-01" (the form uses month inputs, the column is a date). Invalid -> undefined. */
export function toDbDate(raw: unknown): string | undefined {
  const m = MONTH_RE.exec(trim(raw));
  if (!m) return undefined;
  const [, y, mo, d] = m;
  if (d) {
    // reject 31 February and friends
    const t = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
    if (t.getUTCMonth() !== Number(mo) - 1) return undefined;
  }
  return `${y}-${mo}-01`;
}

/**
 * Kebalikan `toDbDate` untuk mengisi input bulan: ambil "YYYY-MM" dari awal tanggal atau timestamp; null atau sampah menjadi "".
 */
/** "2023-06-01" (or a timestamp) -> "2023-06" for a month input; empty for null or garbage. */
export function toMonthInput(raw: unknown): string {
  const m = /^(\d{4})-(0[1-9]|1[0-2])/.exec(trim(raw));
  return m ? `${m[1]}-${m[2]}` : "";
}

// Singkatan bulan bahasa Indonesia; indeks 0 sampai 11.
const MONTHS_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

/**
 * Tanggal ke teks tampil: "2023-06-01" menjadi "Jun 2023"; nilai hilang atau tak valid menjadi "".
 */
/** "2023-06-01" -> "Jun 2023". Empty string when the value is missing or invalid. */
export function formatMonthYear(raw: unknown): string {
  const m = /^(\d{4})-(0[1-9]|1[0-2])/.exec(trim(raw));
  return m ? `${MONTHS_ID[Number(m[2]) - 1]} ${m[1]}` : "";
}

// Bulan sekarang dalam bentuk "YYYY-MM" (UTC; `padStart(2, "0")` menambah nol di depan bulan satu digit). Karena bentuknya seragam, dua bulan bisa dibandingkan sebagai teks dengan `>` dan `<`.
const currentMonth = (now: Date) => `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;

/**
 * Memecah isian menjadi daftar satu butir per baris: dipotong per baris (`/\r?\n/` menerima Windows dan Unix), tiap butir di-`trim`, yang kosong dibuang (`filter(Boolean)`), duplikat (tanpa membedakan huruf besar kecil) dibuang oleh `dedupe`.
 */
/** One entry per line, trimmed, blank lines dropped, duplicates (case-insensitive) dropped. */
export function splitLines(raw: unknown): string[] {
  return dedupe(trim(raw).split(/\r?\n/).map((s) => s.trim()).filter(Boolean));
}

/**
 * Seperti `splitLines` tetapi pemisahnya koma, titik koma, atau baris baru (regex `/[,;\n]/`).
 */
/** Comma, semicolon or newline separated list, trimmed, duplicates (case-insensitive) dropped. */
export function splitList(raw: unknown): string[] {
  return dedupe(trim(raw).split(/[,;\n]/).map((s) => s.trim()).filter(Boolean));
}

/**
 * Membuang duplikat tanpa membedakan huruf besar kecil, mempertahankan urutan dan penulisan butir pertama. Memakai `Set` kunci huruf kecil.
 */
function dedupe(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const it of items) {
    const k = it.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(it);
    }
  }
  return out;
}

/**
 * Mengubah kolom jsonb `achievements` menjadi daftar teks yang aman dirender. Menerima teks JSON (di-`JSON.parse` aman lewat `safeJson`) atau array. Butir teks dipakai apa adanya; butir objek `{ title, detail }` digabung menjadi "judul: rincian"; yang lain dibuang. Efek samping: tidak ada.
 */
/**
 * work_experiences.achievements is jsonb. The UI writes plain strings; the UAT seed wrote objects
 * ({ title, detail }). Both must render, otherwise an object child crashes the page.
 */
export function normalizeAchievements(raw: unknown): string[] {
  const list = typeof raw === "string" ? safeJson(raw) : raw;
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const it of list) {
    if (typeof it === "string" && it.trim()) out.push(it.trim());
    else if (it && typeof it === "object") {
      const o = it as Record<string, unknown>;
      const text = [trim(o.title), trim(o.detail)].filter(Boolean).join(": ");
      if (text) out.push(text);
    }
  }
  return out;
}

/**
 * Mengubah kolom jsonb `skills_used` menjadi daftar teks tidak kosong. Type guard `(x): x is string` mempersempit tipe elemen.
 */
/** skills_used is jsonb; keep only non-empty strings. */
export function normalizeStringList(raw: unknown): string[] {
  const list = typeof raw === "string" ? safeJson(raw) : raw;
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()) : [];
}

/**
 * `JSON.parse` yang tidak melempar galat: teks rusak menghasilkan undefined (blok `catch` tanpa variabel).
 */
function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------------------------
// Work experience  (table work_experiences)
// ---------------------------------------------------------------------------------------------

// Pilihan jenis pekerjaan: nilai yang disimpan (`value`) dan label tampil. `as const` membuat daftar hanya-baca dengan tipe literal; validator memeriksa nilai formulir ada di daftar ini.
export const EMPLOYMENT_TYPES = [
  { value: "full-time", label: "Penuh waktu" },
  { value: "part-time", label: "Paruh waktu" },
  { value: "contract", label: "Kontrak" },
  { value: "internship", label: "Magang" },
  { value: "freelance", label: "Freelance" },
] as const;

// Pilihan model kerja (di kantor, hybrid, remote), pola sama dengan jenis pekerjaan.
export const LOCATION_TYPES = [
  { value: "on-site", label: "Di kantor" },
  { value: "hybrid", label: "Hybrid" },
  { value: "remote", label: "Remote" },
] as const;

// Penanda di kolom `notes` pengalaman bahwa bulan mulai atau selesai hanya perkiraan (CV hanya menulis tahun). Dibaca balik oleh `hasYearOnlyExperienceNote` dan oleh perhitungan lama kerja yang konservatif.
export const YEAR_ONLY_EXPERIENCE_NOTE = "Hanya tahun: bulan mulai atau selesai tidak tercantum.";
// Regex pengenal penanda tahun saja: frasa "hanya tahun" atau "bulan mulai/selesai tidak tercantum", tanpa membedakan huruf besar kecil (flag `i`).
const YEAR_ONLY_NOTE_RE = /hanya tahun|bulan (?:mulai|selesai) tidak tercantum/i;

/**
 * True bila `notes` (teks atau array teks) memuat penanda tahun saja. Bentuk lain menghasilkan false.
 */
export function hasYearOnlyExperienceNote(notes: unknown): boolean {
  if (typeof notes === "string") return YEAR_ONLY_NOTE_RE.test(notes);
  if (Array.isArray(notes)) return notes.some((n) => YEAR_ONLY_NOTE_RE.test(String(n ?? "")));
  return false;
}

/**
 * Isian formulir pengalaman kerja: semua teks karena berasal dari input HTML (kecuali `is_current` dan `year_only`). `year_only` tiga keadaan: true (tandai perkiraan), false (hapus penanda), tidak ada (jangan sentuh kolom `notes`).
 */
export interface ExperienceForm {
  company_name: string;
  role_title: string;
  employment_type: string;
  location_type: string;
  /** month input, YYYY-MM */
  start_date: string;
  /** month input, YYYY-MM; ignored when is_current */
  end_date: string;
  is_current: boolean;
  /** True bila bulan mulai/selesai perkiraan (menulis penanda ke `work_experiences.notes` untuk `conservativeYearOnly`). */
  year_only?: boolean;
  description: string;
  /** one per line */
  achievements: string;
  /** comma separated */
  skills_used: string;
}

// Bentuk baris yang ditulis ke `work_experiences`: tipe mengikuti kolom (tanggal teks `YYYY-MM-DD`, `achievements` dan `skills_used` array teks yang disimpan sebagai jsonb).
/** Columns the editor writes (user_id is added by the service). */
export interface ExperienceRow {
  company_name: string;
  role_title: string;
  employment_type: string;
  location_type: string;
  start_date: string;
  end_date: string | null;
  is_current: boolean;
  description: string | null;
  achievements: string[];
  skills_used: string[];
  notes?: string | null;
}

/**
 * Formulir pengalaman kosong dengan nilai awal: jenis "full-time", model "on-site". Berupa fungsi supaya tiap pemanggilan mendapat objek baru.
 */
export const emptyExperienceForm = (): ExperienceForm => ({
  company_name: "",
  role_title: "",
  employment_type: "full-time",
  location_type: "on-site",
  start_date: "",
  end_date: "",
  is_current: false,
  description: "",
  achievements: "",
  skills_used: "",
});

/**
 * Mengubah baris database menjadi isian formulir. `Record<string, any>` menerima baris dari database dengan bentuk longgar. Tanggal diubah ke format input bulan; tanggal selesai dikosongkan bila masih bekerja; penanda tahun saja dipulihkan; daftar jsonb dirapikan lalu digabung (pencapaian per baris, skill dengan koma). Spread bersyarat `...(kondisi ? {...} : {})` menambah kunci hanya bila perlu.
 */
export function experienceToForm(row: Record<string, any>): ExperienceForm {
  return {
    company_name: trim(row.company_name),
    role_title: trim(row.role_title),
    employment_type: trim(row.employment_type) || "full-time",
    location_type: trim(row.location_type) || "on-site",
    start_date: toMonthInput(row.start_date),
    end_date: row.is_current ? "" : toMonthInput(row.end_date),
    is_current: row.is_current === true,
    ...(hasYearOnlyExperienceNote(row.notes) ? { year_only: true } : {}),
    description: trim(row.description),
    achievements: normalizeAchievements(row.achievements).join("\n"),
    skills_used: normalizeStringList(row.skills_used).join(", "),
  };
}

/**
 * Memvalidasi formulir pengalaman kerja. Parameter: `form` dan `now` (tanggal acuan; bisa diisi tes). Nilai kembali: `ValidationResult` (baris siap simpan atau galat per kolom).
 *
 * Aturan: perusahaan dan posisi wajib (maksimal 120); jenis pekerjaan dan model kerja harus dari daftar; tanggal mulai wajib, sah, tidak di masa depan; bila tidak sedang bekerja, tanggal selesai wajib, sah, tidak di masa depan, tidak sebelum mulai; deskripsi maksimal 2000; pencapaian maksimal 10 butir dan 200 karakter per butir; skill maksimal 20 dan 40 karakter per skill.
 * Catatan `notes` tiga keadaan: `year_only` true menulis penanda, false mengosongkannya (null), tidak diisi tidak menyertakan kolom itu.
 * Efek samping: tidak ada.
 */
export function validateExperience(form: ExperienceForm, now: Date = new Date()): ValidationResult<ExperienceForm, ExperienceRow> {
  const errors: FieldErrors<ExperienceForm> = {};
  const company = trim(form.company_name);
  const role = trim(form.role_title);
  if (!company) errors.company_name = "Nama perusahaan wajib diisi.";
  else if (company.length > LIMITS.name) errors.company_name = `Maksimal ${LIMITS.name} karakter.`;
  if (!role) errors.role_title = "Posisi wajib diisi.";
  else if (role.length > LIMITS.name) errors.role_title = `Maksimal ${LIMITS.name} karakter.`;

  if (!EMPLOYMENT_TYPES.some((t) => t.value === form.employment_type)) errors.employment_type = "Pilih jenis pekerjaan.";
  if (!LOCATION_TYPES.some((t) => t.value === form.location_type)) errors.location_type = "Pilih model kerja.";

  // Perbandingan "tidak di masa depan" memakai teks "YYYY-MM" (lihat `currentMonth`).
  const nowMonth = currentMonth(now);
  const start = toDbDate(form.start_date);
  if (!trim(form.start_date)) errors.start_date = "Tanggal mulai wajib diisi.";
  else if (!start) errors.start_date = "Tanggal mulai tidak valid.";
  else if (start.slice(0, 7) > nowMonth) errors.start_date = "Tanggal mulai tidak boleh di masa depan.";

  let end: string | null = null;
  if (!form.is_current) {
    const e = toDbDate(form.end_date);
    if (!trim(form.end_date)) errors.end_date = "Tanggal selesai wajib diisi, atau centang \"Masih bekerja di sini\".";
    else if (!e) errors.end_date = "Tanggal selesai tidak valid.";
    else if (e.slice(0, 7) > nowMonth) errors.end_date = "Tanggal selesai tidak boleh di masa depan. Centang \"Masih bekerja di sini\" bila masih berjalan.";
    else if (start && e < start) errors.end_date = "Tanggal selesai tidak boleh sebelum tanggal mulai.";
    else end = e;
  }

  const description = trim(form.description);
  if (description.length > LIMITS.longText) errors.description = `Maksimal ${LIMITS.longText} karakter.`;

  const achievements = splitLines(form.achievements);
  if (achievements.length > LIMITS.maxAchievements) errors.achievements = `Maksimal ${LIMITS.maxAchievements} pencapaian.`;
  else if (achievements.some((a) => a.length > LIMITS.listItem)) errors.achievements = `Tiap pencapaian maksimal ${LIMITS.listItem} karakter.`;

  const skillsUsed = splitList(form.skills_used);
  if (skillsUsed.length > LIMITS.maxSkillsUsed) errors.skills_used = `Maksimal ${LIMITS.maxSkillsUsed} skill.`;
  else if (skillsUsed.some((s) => s.length > LIMITS.skillUsedLength)) errors.skills_used = `Tiap skill maksimal ${LIMITS.skillUsedLength} karakter.`;

  if (Object.keys(errors).length > 0 || !start) return { ok: false, errors };
  return {
    ok: true,
    row: {
      company_name: company,
      role_title: role,
      employment_type: form.employment_type,
      location_type: form.location_type,
      start_date: start,
      end_date: form.is_current ? null : end,
      is_current: form.is_current,
      description: description || null,
      achievements,
      skills_used: skillsUsed,
      ...(form.year_only === true ? { notes: YEAR_ONLY_EXPERIENCE_NOTE } : form.year_only === false ? { notes: null } : {}),
    },
  };
}

/**
 * Mengurutkan pengalaman: yang mulai paling baru dulu; bila tanggal mulai sama, yang masih berjalan didahulukan. `[...items]` menyalin supaya array asli tidak berubah; pembanding mengembalikan 1 atau -1 (positif = b dulu). Tanggal berbentuk ISO sehingga cukup dibandingkan sebagai teks. Tipe generik `T extends {...}` menerima baris apa pun yang punya kolom itu.
 */
/** Newest start first; a current job outranks a finished one that started on the same date. */
export function sortExperiences<T extends { start_date?: unknown; is_current?: unknown }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const da = trim(a.start_date);
    const db = trim(b.start_date);
    if (da !== db) return da < db ? 1 : -1;
    return (b.is_current === true ? 1 : 0) - (a.is_current === true ? 1 : 0);
  });
}

// ---------------------------------------------------------------------------------------------
// Education  (table education)
// ---------------------------------------------------------------------------------------------

// Saran jenjang untuk isian pendidikan; isiannya tetap teks bebas.
export const DEGREE_SUGGESTIONS = ["SMA/SMK", "D3", "D4", "S1", "S2", "S3"] as const;
// Tahun paling awal yang diterima (juga dipakai tanggal penghargaan).
export const MIN_YEAR = 1950;
/** Expected graduation may lie a few years ahead. */
export const MAX_YEARS_AHEAD = 8;

/**
 * Isian formulir pendidikan; tahun dan IPK berupa teks karena dari input HTML.
 */
export interface EducationForm {
  institution: string;
  degree: string;
  field_of_study: string;
  start_year: string;
  end_year: string;
  is_current: boolean;
  gpa: string;
  max_gpa: string;
  description: string;
}

/**
 * Baris yang ditulis ke `education`: tahun dan IPK berupa angka atau null.
 */
export interface EducationRow {
  institution: string;
  degree: string;
  field_of_study: string | null;
  start_year: number;
  end_year: number | null;
  is_current: boolean;
  gpa: number | null;
  max_gpa: number | null;
  description: string | null;
}

/**
 * Formulir pendidikan kosong; skala IPK bawaan "4".
 */
export const emptyEducationForm = (): EducationForm => ({
  institution: "",
  degree: "",
  field_of_study: "",
  start_year: "",
  end_year: "",
  is_current: false,
  gpa: "",
  max_gpa: "4",
  description: "",
});

/**
 * Baris database -> isian formulir. Fungsi dalam `num` mengubah angka atau teks tidak kosong menjadi teks, selain itu "". Tahun lulus dikosongkan bila masih menempuh; skala IPK bawaan "4".
 */
export function educationToForm(row: Record<string, any>): EducationForm {
  const num = (v: unknown) => (typeof v === "number" || (typeof v === "string" && v.trim() !== "") ? String(v) : "");
  return {
    institution: trim(row.institution),
    degree: trim(row.degree),
    field_of_study: trim(row.field_of_study),
    start_year: num(row.start_year),
    end_year: row.is_current ? "" : num(row.end_year),
    is_current: row.is_current === true,
    gpa: num(row.gpa),
    max_gpa: num(row.max_gpa) || "4",
    description: trim(row.description),
  };
}

/**
 * Memvalidasi formulir pendidikan. Parameter: `form`, `now` (tahun acuan).
 *
 * Aturan: institusi wajib (maksimal 120); jenjang wajib (maksimal 100); bidang maksimal 100; tahun masuk empat digit antara 1950 dan tahun ini; tahun lulus wajib kecuali masih menempuh, tidak lebih dari tahun ini + 8 (lulus perkiraan), tidak sebelum tahun masuk; IPK berpasangan dengan skalanya (skala kosong dianggap 4, harus lebih dari 0 dan paling banyak 100; IPK tidak melebihi skala; koma desimal diterima); deskripsi maksimal 2000.
 * Nilai kembali: `ValidationResult`. Efek samping: tidak ada.
 */
export function validateEducation(form: EducationForm, now: Date = new Date()): ValidationResult<EducationForm, EducationRow> {
  const errors: FieldErrors<EducationForm> = {};
  const year = now.getUTCFullYear();

  const institution = trim(form.institution);
  if (!institution) errors.institution = "Nama institusi wajib diisi.";
  else if (institution.length > LIMITS.name) errors.institution = `Maksimal ${LIMITS.name} karakter.`;

  const degree = trim(form.degree);
  if (!degree) errors.degree = "Jenjang wajib diisi, misalnya S1 atau D3.";
  else if (degree.length > LIMITS.shortText) errors.degree = `Maksimal ${LIMITS.shortText} karakter.`;

  const field = trim(form.field_of_study);
  if (field.length > LIMITS.shortText) errors.field_of_study = `Maksimal ${LIMITS.shortText} karakter.`;

  const start = parseYear(form.start_year);
  if (!trim(form.start_year)) errors.start_year = "Tahun masuk wajib diisi.";
  else if (start === undefined) errors.start_year = "Tahun masuk harus empat digit, misalnya 2021.";
  else if (start < MIN_YEAR || start > year) errors.start_year = `Tahun masuk harus antara ${MIN_YEAR} dan ${year}.`;

  let end: number | null = null;
  if (!form.is_current) {
    const e = parseYear(form.end_year);
    if (!trim(form.end_year)) errors.end_year = "Tahun lulus wajib diisi, atau centang \"Masih menempuh\".";
    else if (e === undefined) errors.end_year = "Tahun lulus harus empat digit, misalnya 2025.";
    else if (e > year + MAX_YEARS_AHEAD) errors.end_year = `Tahun lulus tidak boleh lebih dari ${year + MAX_YEARS_AHEAD}.`;
    else if (start !== undefined && start >= MIN_YEAR && e < start) errors.end_year = "Tahun lulus tidak boleh sebelum tahun masuk.";
    else end = e;
  }

  // GPA: both numbers or neither. Indonesian users write 3,75.
  let gpa: number | null = null;
  let maxGpa: number | null = null;
  if (trim(form.gpa) !== "") {
    const g = parseDecimal(form.gpa);
    const mx = trim(form.max_gpa) === "" ? 4 : parseDecimal(form.max_gpa);
    if (g === undefined) errors.gpa = "IPK harus berupa angka, misalnya 3,75.";
    else if (mx === undefined || mx <= 0 || mx > 100) errors.max_gpa = "Skala IPK harus angka lebih dari 0 dan paling banyak 100, misalnya 4.";
    else if (g > mx) errors.gpa = `IPK tidak boleh lebih besar dari skala (${mx}).`;
    else {
      gpa = g;
      maxGpa = mx;
    }
  }

  const description = trim(form.description);
  if (description.length > LIMITS.longText) errors.description = `Maksimal ${LIMITS.longText} karakter.`;

  if (Object.keys(errors).length > 0 || start === undefined) return { ok: false, errors };
  return {
    ok: true,
    row: {
      institution,
      degree,
      field_of_study: field || null,
      start_year: start,
      end_year: form.is_current ? null : end,
      is_current: form.is_current,
      gpa,
      max_gpa: maxGpa,
      description: description || null,
    },
  };
}

/**
 * Mengurutkan pendidikan: tahun masuk terbaru dulu. Fungsi dalam `y` mengubah nilai ke angka (bukan angka menjadi 0).
 */
/** Newest start year first. */
export function sortEducation<T extends { start_year?: unknown }>(items: T[]): T[] {
  const y = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);
  return [...items].sort((a, b) => y(b.start_year) - y(a.start_year));
}

// ---------------------------------------------------------------------------------------------
// Skills  (table user_skills)
// ---------------------------------------------------------------------------------------------

// Kategori skill (nilai disimpan dan label tampil): teknis, tools, bahasa, soft skill.
export const SKILL_CATEGORIES = [
  { value: "technical", label: "Teknis" },
  { value: "tool", label: "Tools" },
  { value: "language", label: "Bahasa" },
  { value: "soft", label: "Soft skill" },
] as const;

// Tingkat kemahiran 1 sampai 5 dengan label Indonesia.
export const PROFICIENCY_LEVELS = [
  { value: 1, label: "Pemula" },
  { value: 2, label: "Dasar" },
  { value: 3, label: "Menengah" },
  { value: 4, label: "Mahir" },
  { value: 5, label: "Ahli" },
] as const;

// Batas 50 skill per pengguna (dicek saat menambah skill baru).
export const MAX_SKILLS = 50;
/** `user_skills.source` value for a skill typed in the UI (the seed script leaves it empty). */
export const SKILL_SOURCE_MANUAL = "manual";

/**
 * Isian formulir skill: nama, kategori, tingkat (teks dari kotak pilihan), lama pengalaman (teks, opsional).
 */
export interface SkillForm {
  name: string;
  category: string;
  /** 1..5 as text from a select */
  proficiency_level: string;
  /** optional, years */
  years_experience: string;
}

/**
 * Baris yang ditulis ke `user_skills`. `is_verified` selalu false untuk isian pengguna; `source` menandai asal (manual atau impor).
 */
export interface SkillRow {
  name: string;
  category: string;
  proficiency_level: number;
  years_experience: number | null;
  is_verified: boolean;
  source: string;
}

/**
 * Formulir skill kosong: kategori "technical", tingkat "3" (menengah).
 */
export const emptySkillForm = (): SkillForm => ({
  name: "",
  category: "technical",
  proficiency_level: "3",
  years_experience: "",
});

/**
 * Baris database -> isian formulir. Tingkat di luar bilangan bulat 1 sampai 5 diganti "3"; `years_experience` null atau undefined menjadi "".
 */
export function skillToForm(row: Record<string, any>): SkillForm {
  const level = Number(row.proficiency_level);
  return {
    name: trim(row.name),
    category: trim(row.category) || "technical",
    proficiency_level: Number.isInteger(level) && level >= 1 && level <= 5 ? String(level) : "3",
    years_experience: row.years_experience === null || row.years_experience === undefined ? "" : String(row.years_experience),
  };
}

/**
 * Konteks validasi skill: daftar skill yang sudah ada (untuk deteksi nama kembar dan batas jumlah) dan id skill yang sedang diedit (supaya tidak bentrok dengan dirinya sendiri).
 */
export interface SkillContext {
  /** names of the skills the user already has */
  existing: Array<{ id?: string; name?: string }>;
  /** id of the skill being edited, so it does not clash with itself */
  editingId?: string | null;
}

/**
 * Memvalidasi formulir skill. Aturan: nama wajib, spasi berlebih dirapikan (`/\s+/g` jadi satu spasi), maksimal 60 karakter, tidak kembar dengan skill lain (tanpa membedakan huruf besar kecil; skill yang sedang diedit dikecualikan), dan jumlah skill belum mencapai 50 (hanya saat menambah); kategori dari daftar; tingkat bilangan bulat 1 sampai 5; lama pengalaman (opsional) angka sampai 60.
 * Parameter `ctx` punya nilai bawaan daftar kosong. Nilai kembali: `ValidationResult`. Efek samping: tidak ada.
 */
export function validateSkill(form: SkillForm, ctx: SkillContext = { existing: [] }): ValidationResult<SkillForm, SkillRow> {
  const errors: FieldErrors<SkillForm> = {};
  const name = trim(form.name).replace(/\s+/g, " ");
  if (!name) errors.name = "Nama skill wajib diisi.";
  else if (name.length > LIMITS.skillName) errors.name = `Maksimal ${LIMITS.skillName} karakter.`;
  else {
    const clash = ctx.existing.some((s) => s.id !== ctx.editingId && trim(s.name).toLowerCase() === name.toLowerCase());
    if (clash) errors.name = "Skill ini sudah ada di daftarmu.";
    else if (!ctx.editingId && ctx.existing.length >= MAX_SKILLS) errors.name = `Maksimal ${MAX_SKILLS} skill.`;
  }

  if (!SKILL_CATEGORIES.some((c) => c.value === form.category)) errors.category = "Pilih kategori.";

  const level = Number(form.proficiency_level);
  if (!Number.isInteger(level) || level < 1 || level > 5) errors.proficiency_level = "Pilih tingkat 1 sampai 5.";

  let years: number | null = null;
  if (trim(form.years_experience) !== "") {
    const y = parseDecimal(form.years_experience);
    if (y === undefined || y > 60) errors.years_experience = "Lama pengalaman harus angka antara 0 dan 60 tahun.";
    else years = y;
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    row: {
      name,
      category: form.category,
      proficiency_level: level,
      years_experience: years,
      is_verified: false,
      source: SKILL_SOURCE_MANUAL,
    },
  };
}

/**
 * Mengurutkan skill: tingkat tertinggi dulu, lalu nama menurut abjad. Operator `||` jatuh ke pembanding nama bila selisih tingkat 0; `localeCompare` membandingkan teks menurut aturan bahasa.
 */
/** Highest level first, then name. */
export function sortSkills<T extends { name?: unknown; proficiency_level?: unknown }>(items: T[]): T[] {
  const lv = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);
  return [...items].sort((a, b) => lv(b.proficiency_level) - lv(a.proficiency_level) || trim(a.name).localeCompare(trim(b.name)));
}

// ---------------------------------------------------------------------------------------------
// Achievements: penghargaan dan publikasi  (table achievements)
// ---------------------------------------------------------------------------------------------

// Pilihan kategori di formulir penghargaan: award, publication, other, dengan label Indonesia.
/**
 * `achievements.category` adalah teks bebas di database. Nilai yang dipakai: "award" dan "publication" (impor PDF
 * LinkedIn dan editor), "other" (pilihan Lainnya di editor), serta nilai lama dari data contoh seperti "competition"
 * dan "community". Nilai lama itu tampil sebagai Lainnya dan tetap dipertahankan saat barisnya diubah.
 */
export const ACHIEVEMENT_CATEGORIES = [
  { value: "award", label: "Penghargaan" },
  { value: "publication", label: "Publikasi" },
  { value: "other", label: "Lainnya" },
] as const;

// Batas panjang judul (200), penyelenggara (120), dan deskripsi (sama dengan batas teks panjang). Satu sumber untuk editor dan impor PDF.
export const ACHIEVEMENT_TITLE_MAX = 200;
export const ACHIEVEMENT_ISSUER_MAX = 120;
export const ACHIEVEMENT_DESCRIPTION_MAX = LIMITS.longText;

// Baris yang ditulis ke `achievements`: tanggal selalu tanggal 1 (`YYYY-MM-01`); `is_featured` menandai penghargaan unggulan.
/** Baris `achievements` yang ditulis (kolom `url` tidak disentuh, user_id ditambahkan layanan). */
export interface AchievementRow {
  title: string;
  category: string;
  issuer: string | null;
  /** `YYYY-MM-01` */
  achievement_date: string | null;
  description: string | null;
  is_featured: boolean;
}

/**
 * Masukan validator penghargaan: semua `unknown` supaya bisa menerima isian formulir maupun data hasil impor tanpa konversi dulu.
 */
export interface AchievementInput {
  title: unknown;
  category: unknown;
  issuer: unknown;
  achievement_date: unknown;
  description: unknown;
  is_featured?: unknown;
}

/**
 * Kolom yang divalidasi pada penghargaan, dan `AchievementErrors` = peta galat per kolom itu (opsional).
 */
export type AchievementField = "title" | "category" | "issuer" | "achievement_date" | "description";
export type AchievementErrors = Partial<Record<AchievementField, string>>;

// Kategori yang diterima impor PDF: hanya award dan publication. `readonly string[]` = array hanya-baca.
/** Jenis yang dihasilkan impor PDF LinkedIn (Honors-Awards dan Publications). Editor juga menerima "other". */
export const IMPORT_ACHIEVEMENT_CATEGORIES: readonly string[] = ["award", "publication"];

/**
 * Validator penghargaan tunggal (editor dan impor). Parameter: `a` masukan, `now` tanggal acuan, `categories` kategori yang diizinkan (bawaan hanya award dan publication; editor memberi tiga).
 *
 * Langkah: judul wajib dan maksimal 200; kategori harus teks yang ada di daftar (pesan galat berbeda bila "other" diizinkan); penyelenggara maksimal 120; deskripsi maksimal 2000; tanggal (bila diisi) sah lewat `toDbDate`, tidak sebelum 1950, tidak di masa depan; hasil tanggal dinormalkan ke tanggal 1.
 * Nilai kembali: `{ ok: true, row }` atau `{ ok: false, errors }`. Efek samping: tidak ada.
 */
/**
 * Satu-satunya aturan penghargaan dan publikasi, dipakai editor Profil dan impor PDF LinkedIn: judul wajib dan paling
 * banyak 200 karakter, jenis termasuk `categories`, penyelenggara paling banyak 120, deskripsi paling banyak 2000,
 * tanggal (bila ada) sah, tidak sebelum tahun 1950, dan tidak di masa depan. Tanggal dinormalkan ke `YYYY-MM-01`.
 * Galat diurutkan judul, jenis, penyelenggara, deskripsi, tanggal.
 */
export function checkAchievement(
  a: AchievementInput,
  now: Date = new Date(),
  categories: readonly string[] = IMPORT_ACHIEVEMENT_CATEGORIES,
): { ok: true; row: AchievementRow } | { ok: false; errors: AchievementErrors } {
  const errors: AchievementErrors = {};
  const title = trim(a.title);
  const issuer = trim(a.issuer);
  const description = trim(a.description);
  const dateRaw = trim(a.achievement_date);
  if (!title) errors.title = "Judul kosong.";
  else if (title.length > ACHIEVEMENT_TITLE_MAX) errors.title = `Judul maksimal ${ACHIEVEMENT_TITLE_MAX} karakter.`;
  if (typeof a.category !== "string" || !categories.includes(a.category)) {
    errors.category = categories.includes("other") ? "Pilih jenis: penghargaan, publikasi, atau lainnya." : "Jenis harus penghargaan atau publikasi.";
  }
  if (issuer.length > ACHIEVEMENT_ISSUER_MAX) errors.issuer = `Penyelenggara maksimal ${ACHIEVEMENT_ISSUER_MAX} karakter.`;
  if (description.length > ACHIEVEMENT_DESCRIPTION_MAX) errors.description = `Deskripsi maksimal ${ACHIEVEMENT_DESCRIPTION_MAX} karakter.`;
  let date: string | null = null;
  if (dateRaw) {
    const d = toDbDate(dateRaw);
    if (!d) errors.achievement_date = "Tanggal tidak valid.";
    else if (Number(d.slice(0, 4)) < MIN_YEAR) errors.achievement_date = `Tahun tidak boleh sebelum ${MIN_YEAR}.`;
    else if (d.slice(0, 7) > currentMonth(now)) errors.achievement_date = "Tanggal tidak boleh di masa depan.";
    else date = d;
  }
  if (Object.keys(errors).length > 0 || typeof a.category !== "string") return { ok: false, errors };
  return {
    ok: true,
    row: { title, category: a.category, issuer: issuer || null, achievement_date: date, description: description || null, is_featured: a.is_featured === true },
  };
}

/**
 * Versi untuk impor PDF: hasilnya satu alasan teks (galat pertama yang tidak kosong), bukan peta per kolom, karena baris impor tidak punya kolom formulir.
 */
/** Validator impor PDF LinkedIn: hasilnya alasan pertama yang gagal, bukan peta galat per kolom. */
export function validateAchievement(
  a: AchievementInput,
  now: Date = new Date(),
): { ok: true; row: AchievementRow } | { ok: false; reason: string } {
  const r = checkAchievement(a, now, IMPORT_ACHIEVEMENT_CATEGORIES);
  if (r.ok) return r;
  return { ok: false, reason: Object.values(r.errors).find((m) => !!m) ?? "Data tidak valid." };
}

/**
 * Isian formulir penghargaan. `legacy_category` menyimpan nilai category lama dari data contoh ("competition", "community") supaya tidak hilang saat baris disimpan lagi.
 */
export interface AchievementForm {
  title: string;
  /** "award", "publication", atau "other" (nilai pilihan di formulir) */
  category: string;
  issuer: string;
  /** month input, YYYY-MM; boleh kosong */
  achievement_date: string;
  description: string;
  /** dibawa dari baris yang diubah; editor tidak mengubahnya */
  is_featured: boolean;
  /** nilai category lama di luar tiga pilihan ("competition", "community"), dipertahankan saat tetap memilih Lainnya */
  legacy_category: string;
}

/**
 * Formulir penghargaan kosong: kategori awal "award".
 */
export const emptyAchievementForm = (): AchievementForm => ({
  title: "",
  category: "award",
  issuer: "",
  achievement_date: "",
  description: "",
  is_featured: false,
  legacy_category: "",
});

/**
 * Baris database -> isian formulir. Hanya "award" dan "publication" yang dikenali; nilai lain tampil sebagai "other", dan nilai aslinya (selain "other") disimpan di `legacy_category`.
 */
export function achievementToForm(row: Record<string, any>): AchievementForm {
  const raw = trim(row.category);
  const known = raw === "award" || raw === "publication";
  return {
    title: trim(row.title),
    category: known ? raw : "other",
    issuer: trim(row.issuer),
    achievement_date: toMonthInput(row.achievement_date),
    description: trim(row.description),
    is_featured: row.is_featured === true,
    legacy_category: known || raw === "other" ? "" : raw,
  };
}

/**
 * Memvalidasi formulir penghargaan lewat `checkAchievement` (tiga kategori diizinkan). Bila pengguna memilih "other" pada baris lama, kategori lama dipulihkan supaya nilai aslinya tidak tertimpa.
 */
export function validateAchievementForm(form: AchievementForm, now: Date = new Date()): ValidationResult<AchievementForm, AchievementRow> {
  const res = checkAchievement(form, now, ACHIEVEMENT_CATEGORIES.map((c) => c.value));
  if (!res.ok) return { ok: false, errors: res.errors };
  // Memilih Lainnya pada baris lama tidak boleh menimpa nilai aslinya ("competition" tetap "competition").
  const legacy = trim(form.legacy_category);
  const category = res.row.category === "other" && legacy ? legacy : res.row.category;
  return { ok: true, row: { ...res.row, category } };
}

/**
 * Label kategori untuk tampilan; selain "award" dan "publication" (termasuk null) menjadi "Lainnya".
 */
/** "award" -> "Penghargaan", "publication" -> "Publikasi", selain itu (juga null) -> "Lainnya". */
export function achievementCategoryLabel(raw: unknown): string {
  const v = trim(raw);
  return ACHIEVEMENT_CATEGORIES.find((c) => c.value === v && c.value !== "other")?.label ?? "Lainnya";
}

/**
 * Teks tampil satu penghargaan, dipakai daftar di langkah 3 dan pratinjau CV. `meta` = jenis, penyelenggara, bulan tahun yang digabung " · " (butir kosong dibuang); `description` kosong bila null atau hanya spasi.
 */
/**
 * Teks yang ditampilkan untuk satu penghargaan, dipakai bersama oleh daftar di langkah 3 dan pratinjau CV
 * supaya keduanya tidak berbeda: meta = jenis · penyelenggara · bulan tahun, description = keterangan
 * (kosong bila NULL atau hanya spasi, sehingga pemanggil cukup memeriksa string kosong).
 */
export function achievementDetails(row: { category?: unknown; issuer?: unknown; achievement_date?: unknown; description?: unknown }): { meta: string; description: string } {
  return {
    meta: [achievementCategoryLabel(row.category), trim(row.issuer), formatMonthYear(row.achievement_date)].filter(Boolean).join(" · "),
    description: trim(row.description),
  };
}

/**
 * Mengurutkan penghargaan: unggulan dulu, lalu tanggal terbaru (tanpa tanggal paling akhir), lalu judul. Pembanding tanggal memakai ternary berantai: `!da ? 1 : !db ? -1 : ...` mendorong yang tanpa tanggal ke belakang.
 */
/** Unggulan dulu, lalu tanggal terbaru (tanpa tanggal paling akhir), lalu judul. */
export function sortAchievements<T extends { title?: unknown; achievement_date?: unknown; is_featured?: unknown }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const fa = a.is_featured === true ? 1 : 0;
    const fb = b.is_featured === true ? 1 : 0;
    if (fa !== fb) return fb - fa;
    const da = trim(a.achievement_date);
    const db = trim(b.achievement_date);
    if (da !== db) return !da ? 1 : !db ? -1 : da < db ? 1 : -1;
    return trim(a.title).localeCompare(trim(b.title));
  });
}

// ---------------------------------------------------------------------------------------------
// Basic profile  (table profiles)
// ---------------------------------------------------------------------------------------------

// Daftar putih kolom `profiles` yang boleh ditulis; email tidak ada karena berasal dari autentikasi. `as const` memberi tipe literal yang juga dipakai tipe `ProfileValidation`.
/** Columns of `profiles` the basic-info step may write. `email` is NOT a column: it comes from auth. */
export const PROFILE_COLUMNS = ["full_name", "current_title", "location", "experience_years", "phone", "linkedin_url", "portfolio_url"] as const;

/**
 * Isian formulir data dasar. `experience_years` angka; `email` opsional dan hanya-baca.
 */
export interface ProfileFormData {
  full_name: string;
  current_title: string;
  location: string;
  experience_years: number;
  phone: string;
  email?: string;
  linkedin_url: string;
  portfolio_url: string;
}

/**
 * Masukan `profileGaps`: nama, jabatan, dan jumlah skill, pengalaman, pendidikan.
 */
export interface ProfileGapsInput {
  full_name: string;
  current_title: string;
  skills: number;
  experiences: number;
  education: number;
}

/**
 * Pesan saat menyimpan entri profil gagal. Langkah: ambil `message` galat bila berupa teks, buang titik dan spasi di ujung (regex `/[.\s]+$/`); dengan pesan -> "Belum tersimpan: <pesan>."; tanpa pesan -> dugaan koneksi putus. Selalu menambahkan bahwa isian masih ada dan pengguna cukup menekan Simpan lagi.
 */
/**
 * Pesan saat menyimpan entri profil (pengalaman, pendidikan, skill, penghargaan) gagal: sebab yang mungkin dan langkah
 * berikutnya. Isian di formulir tidak hilang, jadi pengguna cukup menekan Simpan lagi.
 */
export function saveFailureMessage(err: unknown): string {
  const detail = typeof (err as { message?: unknown } | null)?.message === "string" ? String((err as { message: string }).message).trim().replace(/[.\s]+$/, "") : "";
  const next = "Isianmu masih ada di formulir ini. Periksa koneksi internetmu, lalu tekan Simpan lagi.";
  if (detail) return `Belum tersimpan: ${detail}. ${next}`;
  return `Belum tersimpan. Koneksimu mungkin terputus atau server sedang sibuk. ${next}`;
}

// Teks kolom jabatan di langkah 1 (label, contoh, petunjuk, pesan kurang). Jabatan wajib untuk draf lamaran AI; lulusan baru boleh menulis bidang yang dituju.
/** Kolom jabatan di langkah 1: wajib untuk draf AI (lihat `applyBlockers` di onboarding.ts), tetapi lulusan baru boleh menulis bidang yang dituju. */
export const TITLE_FIELD_LABEL = "Jabatan terakhir atau bidang yang kamu tuju";
export const TITLE_FIELD_PLACEHOLDER = "Contoh: Fresh graduate Akuntansi atau Staf Admin";
export const TITLE_FIELD_HINT = "Wajib diisi sebelum membuat draf lamaran AI. Lulusan baru boleh menulis bidang yang dituju. Dipakai juga sebagai target pencarian lowongan.";
export const TITLE_MISSING_MESSAGE = "Jabatan terakhir atau bidang yang kamu tuju belum diisi.";

/**
 * Keterangan di atas tombol Simpan footer menurut nomor langkah wizard profil (2 dan 3: entri tersimpan lewat tombol kartunya; 4: langkah opsional; 5: simpan dan selesai; lainnya: simpan di akhir boleh).
 */
/**
 * Keterangan di atas tombol Simpan footer. Tombol itu menyimpan data dasar dan preferensi; pengalaman, pendidikan, skill,
 * dan penghargaan tersimpan sendiri lewat tombol di kartunya.
 */
export function saveHintFor(step: number): string {
  if (step === 2 || step === 3) {
    return "Pengalaman, pendidikan, skill, dan penghargaan tersimpan lewat tombol Simpan di kartunya. Tombol Simpan di bawah menyimpan data dasar dan preferensi.";
  }
  if (step === 4) return "Langkah ini opsional. Kamu boleh langsung lanjut tanpa mengisi preferensi.";
  if (step === 5) return "Simpan & Selesai menyimpan data dasar dan preferensi, lalu menunjukkan langkah berikutnya.";
  return "Tombol Simpan menyimpan data dasar dan preferensi. Kamu bisa lanjut dulu dan menyimpan di akhir.";
}

/**
 * Apa yang kurang di profil. `missing` memblokir "Profil siap" (nama, jabatan, minimal satu skill, karena draf lamaran selalu memakainya); `tips` tidak pernah memblokir (lulusan baru boleh tanpa pengalaman kerja). Nilai kembali: dua daftar pesan.
 */
/**
 * What the review step tells the user. `missing` blocks "Profil siap" (the draft prompt always uses name,
 * title and skills); `tips` never blocks: a fresh graduate may have no work experience.
 */
export function profileGaps(p: ProfileGapsInput): { missing: string[]; tips: string[] } {
  const missing: string[] = [];
  const tips: string[] = [];
  if (!trim(p.full_name)) missing.push("Nama lengkap belum diisi.");
  if (!trim(p.current_title)) missing.push(TITLE_MISSING_MESSAGE);
  if (p.skills === 0) missing.push("Belum ada skill. Draf lamaran memakai daftar skill.");
  if (p.experiences === 0) tips.push("Belum ada pengalaman kerja. Boleh dikosongkan bila belum pernah bekerja; magang atau kerja paruh waktu tetap membantu.");
  if (p.education === 0) tips.push("Belum ada riwayat pendidikan. CV hasil AI memakainya.");
  return { missing, tips };
}

// Teks kotak sesudah "Simpan & Selesai": hijau bila tidak ada yang kurang, kuning dan menyebut yang kurang bila ada. Tidak merayakan profil yang belum siap.
/**
 * Kotak sesudah "Simpan & Selesai". Hijau "Profilmu tersimpan" hanya bila langkah Tinjau tidak menemukan yang kurang
 * (nama, jabatan, skill); bila ada, kotaknya kuning dan menyebut yang kurang, bukan merayakan profil yang belum siap.
 */
export const FINISHED_COMPLETE_HEADING = "Profilmu tersimpan";
export const FINISHED_INCOMPLETE_HEADING = "Profilmu tersimpan, tetapi belum lengkap";
export const FINISHED_INCOMPLETE_LEAD = "Lengkapi dulu hal berikut supaya draf lamaran AI tidak kosong:";
export const FINISHED_INCOMPLETE_ACTION = "Lengkapi data dasar";

/**
 * "complete" bila tidak ada kekurangan (`missing` kosong), selain itu "incomplete".
 */
export function finishedKind(gaps: { missing: readonly string[] }): "complete" | "incomplete" {
  return gaps.missing.length === 0 ? "complete" : "incomplete";
}

// Alamat web sah: regex `/^https?:\/\/[^\s/$.?#][^\s]*$/i` (diawali http:// atau https://, karakter pertama setelahnya bukan spasi, "/", "$", ".", "?", "#", sisanya tanpa spasi) dan maksimal 300 karakter. Menolak "http://" kosong dan "http://.com".
const isHttpUrl = (s: string) => {
  if (!/^https?:\/\/[^\s/$.?#][^\s]*$/i.test(s)) return false;
  return s.length <= 300;
};

/**
 * Hasil `buildProfileRow`: baris dengan kunci tepat sebanyak `PROFILE_COLUMNS` (nilai teks, angka, atau null), atau peta galat untuk kunci yang sama. `(typeof PROFILE_COLUMNS)[number]` = gabungan nama kolom dari array itu.
 */
export type ProfileValidation =
  | { ok: true; row: Record<(typeof PROFILE_COLUMNS)[number], string | number | null> }
  | { ok: false; errors: Partial<Record<(typeof PROFILE_COLUMNS)[number], string>> };

/**
 * Menyaring dan memvalidasi data dasar profil; `email` hanya-baca tidak pernah ikut ke upsert (daftar putih kolom).
 *
 * Aturan: nama wajib (maksimal 120); jabatan dan lokasi maksimal 120; tahun pengalaman bilangan bulat 0 sampai 60; telepon opsional berpola `/^\+?[0-9\s\-()]{6,25}$/` (plus di awal opsional, 6 sampai 25 karakter angka, spasi, strip, kurung); alamat LinkedIn dan portofolio opsional tetapi harus http(s). Kolom opsional kosong menjadi null.
 * Nilai kembali: `ProfileValidation`. Efek samping: tidak ada.
 */
/** Whitelist and validate the basic profile. The form's read-only `email` never reaches the upsert. */
export function buildProfileRow(form: ProfileFormData): ProfileValidation {
  const errors: Partial<Record<(typeof PROFILE_COLUMNS)[number], string>> = {};
  const name = trim(form.full_name);
  if (!name) errors.full_name = "Nama lengkap wajib diisi.";
  else if (name.length > LIMITS.name) errors.full_name = `Maksimal ${LIMITS.name} karakter.`;

  const title = trim(form.current_title);
  if (title.length > LIMITS.name) errors.current_title = `Maksimal ${LIMITS.name} karakter.`;
  const location = trim(form.location);
  if (location.length > LIMITS.name) errors.location = `Maksimal ${LIMITS.name} karakter.`;

  const years = Number(form.experience_years);
  if (!Number.isInteger(years) || years < 0 || years > 60) errors.experience_years = "Tahun pengalaman harus bilangan bulat 0 sampai 60.";

  const phone = trim(form.phone);
  if (phone && !/^\+?[0-9\s\-()]{6,25}$/.test(phone)) errors.phone = "Nomor telepon tidak valid.";

  const linkedin = trim(form.linkedin_url);
  if (linkedin && !isHttpUrl(linkedin)) errors.linkedin_url = "Alamat harus diawali http:// atau https://.";
  const portfolio = trim(form.portfolio_url);
  if (portfolio && !isHttpUrl(portfolio)) errors.portfolio_url = "Alamat harus diawali http:// atau https://.";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    row: {
      full_name: name,
      current_title: title || null,
      location: location || null,
      experience_years: years,
      phone: phone || null,
      linkedin_url: linkedin || null,
      portfolio_url: portfolio || null,
    },
  };
}

/**
 * matchScore.ts : menghitung skor kecocokan lowongan terhadap skill pengguna, beserta penyaring dan pengurut yang memakainya.
 *
 * PERAN
 * `jobs.match_score` di database satu angka global untuk semua orang, jadi tidak adil untuk tiap profil. Di sini skor dihitung per pengguna, deterministik, tanpa AI: skor = (skill yang disebut lowongan DAN ada di profil) / (semua skill yang disebut lowongan).
 * Skill lowongan dibaca dari tiga tempat (kamus skill umum, daftar skill eksplisit di requirements/deskripsi, skill profil di luar kamus yang disebut langsung). Bila data tidak cukup, hasilnya status tanpa skor (bukan angka 0 atau karangan).
 * File ini juga memuat: pembersih istilah skill (`cleanSkillTerm`), penyorot skill draf (`highlightedSkills`), penyaring celah skill (`displaySkillGaps`), dan skor urutan komposit untuk daftar lowongan (`computeJobOrderScore`).
 * Fungsi murni (tidak ada jaringan, tidak ada database), dijalankan di browser.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipakai oleh halaman Lowongan (`src/routes/jobs.tsx`), `src/components/JobCard.tsx`, `src/components/AIApplyModal.tsx`, `src/routes/applications.tsx` (penyorotan skill), `src/routes/green-career.tsx`, serta pustaka `src/lib/jobFilters.ts`, `greenMatch.ts`, dan `draftApproval.ts`.
 * - Memanggil `isPendingDetail` dari `src/lib/jobDetail.ts` (menunda skor saat detail lowongan belum lengkap).
 * - Aturan penyorotan sama dengan Edge Function `generate-application` (fungsi `selectTailoredSkills`) supaya draf baru dan lama diperlakukan sama.
 * - Tes penjaga: `tests/matchScore.test.ts`, `tests/matchScoreIndonesianBl004.test.ts`, `tests/jobDetailStateBl005.test.ts`, `tests/searchHintsUiG6.test.ts`, `tests/jobsCompositeOrder.test.ts`.
 *
 * ANALOGI LARAVEL / MYSQL
 * Seperti service class `MatchScorer` yang menghitung `COUNT(matched)/COUNT(required)` di PHP, bukan di SQL. Kamus skill mirip tabel lookup `skills` + `skill_aliases` (satu nama kanonik, banyak alias). Pengurutan `sortByMatch` setara `ORDER BY score DESC` yang stabil.
 *
 * DAFTAR ISI
 * - Tipe dan konstanta: `HIGH_MATCH_THRESHOLD`, `MatchStatus`, `JobMatch`, `MatchJobInput`.
 * - Kamus dan pencarian: `SKILL_DICTIONARY`, `normalize`, `findTerm`, `containsTerm`, `ALIAS_TO_NAME`, `dictionarySkills`, `ID_SKILL_ALIASES`.
 * - Skill profil: `stringsOf`, `profileSkillList`, `profileEntries`, `hasUsableSkills`.
 * - Skill lowongan: `NOT_A_SKILL`, `ROLE_ONLY_TERMS`, `SENTENCE_START`, `DIGIT_SKILL`, `cleanSkillTerm`, `explicitTerms`.
 * - Inti: `computeMatch`, `computeJobCardMatch`, `matchCaption`.
 * - Pengurutan: `sortByMatch`, `sortByScanOrder`, `computeJobOrderScore` (+ `titleOverlapScore`, `locationFitScore`, `freshnessFitScore`).
 * - Penyorot: `highlightedSkills`, `displaySkillGaps`.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Bagaimana skor dihitung, dan kenapa bisa dijelaskan?"
 *    Jawab: skor = jumlah skill cocok / jumlah skill yang disebut lowongan, dibulatkan jadi persen. Daftar skill cocok (`matched`) dan kurang (`missing`) ikut dikembalikan, jadi pengguna bisa melihat dasarnya ("3 dari 5 skill cocok").
 * 2. "Kenapa tidak memakai AI untuk skor?"
 *    Jawab: AI bisa mengarang angka dan tidak konsisten. Cara ini deterministik (masukan sama, hasil sama), bisa dites, dan bila lowongan tidak menyebut skill, hasilnya "tidak ada skor", bukan angka karangan.
 * 3. "Kenapa kata 'go' tidak dihitung sebagai skill Go di lowongan?"
 *    Jawab: 'go' adalah kata Inggris biasa ("go-to-market"). Di lowongan hanya "golang" yang dihitung; di profil, "Go" yang ditulis persis begitu tetap dikenali.
 * 4. "Kenapa skor di daftar bisa berubah setelah detail dibuka?"
 *    Jawab: ringkasan lowongan memuat sedikit skill, jadi skornya perkiraan. Kartu menunda skor (`pending-detail`) saat server masih melengkapi detail.
 */
/**
 * Skor kecocokan lowongan per pengguna, dihitung deterministik di klien.
 *
 * `jobs.match_score` adalah satu angka global untuk semua orang, jadi seorang Apoteker bisa tampil 90% untuk
 * profil Frontend Developer. Skor di sini dihitung dari irisan skill profil pengguna dengan teks lowongan, dan
 * bisa dijelaskan:
 *
 *   skor = skill yang disebut lowongan DAN ada di profil / semua skill yang disebut lowongan
 *
 * "Skill yang disebut lowongan" diambil dari tiga tempat, tanpa AI dan tanpa angka karangan:
 *   1. kamus skill umum (teknologi, IT support dan jaringan, administrasi dan keuangan, desain, pemasaran,
 *      data, serta beberapa kemampuan umum) yang muncul di judul, deskripsi, requirements, dan skill_matches
 *      lowongan;
 *   2. daftar skill yang ditulis eksplisit: item `requirements` yang pendek, dan baris "Requirements: A, B, C"
 *      (atau Persyaratan, Kualifikasi, Skills, Keahlian) di deskripsi;
 *   3. skill profil di luar kamus yang disebut langsung di teks lowongan.
 *
 * Keterbatasan: yang terbaca hanya skill yang tertulis. Lowongan yang tidak menyebut satu skill pun
 * (`no-job-skills`) tidak diberi skor, dan profil tanpa skill (`no-profile-skills`) juga tidak. Kamus
 * hanya mengenali "Go" lewat nama "Golang", karena "go" biasa adalah kata Inggris.
 *
 * Logika TypeScript murni, supaya jalan di bawah `node --test`.
 */

// `isPendingDetail` (jobDetail.ts) = apakah detail lowongan masih menunggu dilengkapi; `type JobDetailInput` = hanya tipe (hilang saat kompilasi). Ekstensi `.ts` eksplisit supaya jalan di bawah `node --test`.
// STATUS BL-005: SELESAI | unit+integrasi LOLOS (tests/jobDetailStateBl005.test.ts, tests/e2e/jobs-detail-state-bl005.spec.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (Dealls Dexa QA 0%->80% (4/5), SEVIMA -> 57% (4/7), detail-enrich 11/11 dilengkapi, bukti vault 51) | BEKU: jangan ubah
import { isPendingDetail, type JobDetailInput } from "./jobDetail.ts";

/**
 * Ambang "Kecocokan tinggi": 80 persen. Dipakai penyaring, urutan, lencana, dan hitungan di halaman Lowongan. Kalau diubah: mengubah angka ini mengubah lowongan mana yang diberi lencana tinggi di seluruh halaman.
 */
/** Batas "Kecocokan tinggi" yang dipakai penyaring, urutan, lencana, dan hitungan di halaman Lowongan. */
export const HIGH_MATCH_THRESHOLD = 80;

/**
 * Status hasil: `ok` (ada skor), `no-profile-skills` (profil tanpa skill), `no-job-skills` (lowongan tidak menyebut skill yang terbaca), `pending-detail` (menunggu detail lengkap).
 */
// STATUS BL-005: SELESAI | unit+integrasi LOLOS (tests/jobDetailStateBl005.test.ts, tests/e2e/jobs-detail-state-bl005.spec.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (Dealls Dexa QA 0%->80% (4/5), SEVIMA -> 57% (4/7), detail-enrich 11/11 dilengkapi, bukti vault 51) | BEKU: jangan ubah
export type MatchStatus = "ok" | "no-profile-skills" | "no-job-skills" | "pending-detail";

/**
 * Hasil kecocokan: `status`, `score` (0..100 hanya bila "ok", selain itu null), `matched`, `missing`, `total` (= matched + missing).
 */
export interface JobMatch {
  status: MatchStatus;
  /** 0..100 hanya bila status "ok"; selain itu null (tidak pernah 0 atau angka bawaan). */
  score: number | null;
  /** Skill yang disebut lowongan dan ada di profil. */
  matched: string[];
  /** Skill yang disebut lowongan tetapi belum ada di profil. */
  missing: string[];
  /** Jumlah skill yang disebut lowongan (matched + missing). */
  total: number;
}

/**
 * Bagian baris lowongan yang dibaca: judul, deskripsi, requirements, `skill_matches`. Semua `unknown` karena data dari database tidak dipercaya.
 */
export interface MatchJobInput {
  title?: unknown;
  description?: unknown;
  requirements?: unknown;
  skill_matches?: unknown;
}

// ---- kamus skill: [nama tampilan, ...alias tambahan] (nama tampilan otomatis menjadi alias) ----------------

/**
 * Kamus skill: tiap baris berbentuk `[nama tampilan, ...alias]`; nama tampilan otomatis menjadi alias (lihat pembuatan `ALIAS_TO_NAME`). Dikelompokkan per bidang (teknologi, IT support, administrasi dan keuangan, desain, pemasaran, data, kemampuan umum).
 * Tipe `string[][]` = array berisi array teks. Kalau diubah: menambah baris langsung membuat skill itu dikenali di lowongan dan profil; alias pendek yang ambigu (mis. "go") sengaja tidak dimasukkan.
 */
const SKILL_DICTIONARY: string[][] = [
  ["JavaScript", "js", "ecmascript", "es6"],
  ["TypeScript"],
  ["React", "reactjs", "react.js", "react js"],
  ["React Native"],
  ["Next.js", "nextjs", "next js"],
  ["Vue", "vuejs", "vue.js", "vue js"],
  ["Nuxt", "nuxt.js", "nuxtjs"],
  ["Angular", "angularjs"],
  ["Svelte", "sveltekit"],
  ["Node.js", "nodejs", "node js", "node"],
  ["Express.js", "expressjs"],
  ["NestJS", "nest.js", "nest js"],
  ["Python"],
  ["Django"],
  ["Flask"],
  ["FastAPI", "fast api"],
  ["Java"],
  ["Spring Boot", "spring framework"],
  ["Kotlin"],
  ["Swift", "swiftui"],
  ["Flutter"],
  ["Dart"],
  ["PHP"],
  ["Laravel"],
  ["C#", "csharp"],
  [".NET", "dotnet", "asp.net"],
  ["C++"],
  ["Rust"],
  ["Ruby"],
  ["Ruby on Rails", "rails"],
  ["SQL"],
  ["PostgreSQL", "postgres"],
  ["MySQL"],
  ["MongoDB", "mongo"],
  ["Redis"],
  ["GraphQL"],
  ["REST API", "restful", "restful api"],
  ["gRPC"],
  ["Docker"],
  ["Kubernetes", "k8s"],
  ["AWS", "amazon web services"],
  ["GCP", "google cloud"],
  ["Azure"],
  ["Terraform"],
  ["Linux"],
  ["Git", "github", "gitlab"],
  ["CI/CD", "cicd"],
  ["Jenkins"],
  ["HTML", "html5"],
  ["CSS", "css3"],
  ["Tailwind CSS", "tailwind", "tailwindcss"],
  ["Sass", "scss"],
  ["Bootstrap"],
  ["Redux"],
  ["Figma"],
  ["Tableau"],
  ["Power BI", "powerbi"],
  ["Excel", "microsoft excel", "ms excel"],
  ["Microsoft Office", "ms office"],
  ["Machine Learning"],
  ["Deep Learning"],
  ["TensorFlow"],
  ["PyTorch"],
  ["Pandas"],
  ["NumPy"],
  ["Data Analysis", "analisis data", "data analytics"],
  ["Scrum"],
  ["Agile"],
  ["Microservices", "microservice"],
  ["Supabase"],
  ["Firebase"],
  ["Jira"],
  ["SEO"],
  ["Komunikasi", "communication", "communication skills"],
  ["Kepemimpinan", "leadership"],
  ["Kerja Tim", "teamwork", "kerja sama tim", "kerjasama tim"],
  ["Bahasa Inggris", "english"],

  // IT support dan operasional. "jaringan" polos dihitung sebagai jaringan komputer (di lowongan IT hampir
  // selalu begitu); "network" polos tidak, karena sering berarti relasi bisnis.
  ["IT Support", "helpdesk", "help desk", "service desk", "technical support", "dukungan teknis"],
  ["Hardware", "perangkat keras"],
  ["Jaringan Komputer", "jaringan", "networking", "computer network", "computer networking"],
  ["Troubleshooting", "troubleshoot"],
  ["Windows", "microsoft windows"],
  ["Windows Server"],
  ["Active Directory"],
  ["TCP/IP", "tcpip"],
  ["LAN/WAN", "lan", "wan", "local area network", "wide area network"],
  ["MikroTik", "routeros"],
  ["Cisco", "ccna", "ccnp"],
  ["CCTV"],
  ["Printer"],
  ["VMware"],
  ["Microsoft 365", "office 365", "m365", "o365"],
  ["Google Workspace", "g suite", "gsuite", "google docs", "google sheets", "google spreadsheet"],
  ["PowerPoint", "microsoft powerpoint", "ms powerpoint", "power point"],
  ["Microsoft Word", "ms word"],

  // Administrasi, keuangan, dan layanan
  ["Administrasi", "administration", "administrative", "administratif"],
  ["Akuntansi", "accounting", "pembukuan", "bookkeeping"],
  ["Perpajakan", "pajak", "taxation", "tax"],
  ["Data Entry", "input data", "pengisian data"],
  ["Customer Service", "layanan pelanggan", "pelayanan pelanggan", "customer support", "customer care"],
  ["Negosiasi", "negotiation"],
  ["Problem Solving", "pemecahan masalah", "pemecah masalah"],
  ["Manajemen Waktu", "time management"],
  ["Public Speaking"],

  // Desain
  ["Desain Grafis", "graphic design", "graphic designer"],
  ["Adobe Photoshop", "photoshop"],
  ["Adobe Illustrator", "illustrator"],
  ["Adobe Premiere", "premiere pro"],
  ["After Effects", "adobe after effects"],
  ["Canva"],
  ["CorelDRAW", "corel draw"],
  ["UI/UX Design", "ui ux", "uiux", "ux design", "ui design", "ux research"],
  ["Video Editing", "edit video", "pengeditan video"],

  // Pemasaran dan konten
  ["Copywriting", "copywriter", "copy writing"],
  ["Social Media", "media sosial", "sosial media", "social media marketing", "social media management"],
  ["Digital Marketing", "pemasaran digital", "online marketing"],
  ["Content Creation", "content creator", "pembuatan konten", "pembuat konten", "content production", "produksi konten"],
  ["Content Writing", "content writer", "penulisan konten"],
  ["Email Marketing"],
  ["Google Analytics", "ga4"],
  ["Google Ads", "google adwords"],
  ["Meta Ads", "facebook ads", "instagram ads"],

  // Data
  ["Data Visualization", "visualisasi data"],
  ["Looker Studio", "google data studio"],
  ["Statistika", "statistik", "statistics"],
  ["ETL"],
];

// Dua penanganan khusus untuk "Go" (lihat komentar lama di atas): di lowongan hanya alias "golang"; di profil, kata "go" yang persis dikenali sebagai Go (`PROFILE_ONLY_ALIASES`, objek kunci teks ke nama tampilan).
/**
 * Go: di lowongan hanya "golang" yang dihitung, karena "go" biasa adalah kata Inggris ("go-to-market").
 * Di profil, "Go" yang ditulis persis begitu tetap dikenali sebagai Go.
 */
const GO_ALIAS = "golang";
const PROFILE_ONLY_ALIASES: Record<string, string> = { go: "Go" };

// Dua kalimat keterangan bila skor tidak ada (dipakai `matchCaption`).
export const NO_PROFILE_SKILLS_TEXT = "Lengkapi skill di Profil untuk melihat kecocokan";
export const NO_JOB_SKILLS_TEXT = "Skill yang diminta lowongan ini belum terbaca";

// ---- normalisasi dan pencarian ------------------------------------------------------------------------

/**
 * Menormalkan teks untuk pencocokan: huruf kecil; karakter selain a-z, 0-9, `+`, `#`, `.` menjadi spasi (regex `/[^a-z0-9+#.]+/g`; `^` di dalam kurung siku = "selain"; `+` `#` `.` dipertahankan untuk "c++", "c#", "node.js"); spasi berulang jadi satu (`/\s+/g`); `trim`.
 */
/** Huruf kecil; hanya a-z, 0-9, + # . yang dipertahankan (untuk "c++", "c#", "node.js"); sisanya jadi spasi. */
function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9+#.]+/g, " ").replace(/\s+/g, " ").trim();
}

// True bila satu karakter adalah huruf kecil atau angka (regex `/[a-z0-9]/`).
const isAlnum = (c: string): boolean => /[a-z0-9]/.test(c);

/**
 * Mencari posisi kemunculan `term` yang berdiri sendiri dalam teks `hay` (haystack, sudah dinormalkan).
 *
 * Parameter: `hay`, `term`. Nilai kembali: array indeks awal kemunculan.
 * Langkah: loop tanpa akhir `for (;;)` yang berhenti dengan `break` bila `indexOf` tidak menemukan lagi; untuk tiap temuan, periksa karakter sebelum dan sesudahnya: bila term diawali (atau diakhiri) huruf/angka, karakter di sebelahnya TIDAK boleh huruf/angka,
 * supaya "java" tidak cocok di dalam "javascript". Lalu cari lagi mulai satu karakter sesudah temuan (`from = i + 1`) agar kemunculan yang tumpang tindih tidak terlewat.
 * Efek samping: tidak ada.
 * Kalau diubah: menghapus pemeriksaan batas kata membuat "java" dihitung ada di setiap lowongan JavaScript, dan skor melonjak palsu.
 */
/** Posisi kemunculan `term` yang berdiri sendiri (bukan potongan kata lain: "java" tidak ada di "javascript"). */
function findTerm(hay: string, term: string): number[] {
  const out: number[] = [];
  if (!term) return out;
  let from = 0;
  for (;;) {
    const i = hay.indexOf(term, from);
    if (i < 0) break;
    const before = i > 0 ? hay[i - 1] : " ";
    const after = i + term.length < hay.length ? hay[i + term.length] : " ";
    const startOk = !(isAlnum(term[0]) && isAlnum(before));
    const endOk = !(isAlnum(term[term.length - 1]) && isAlnum(after));
    if (startOk && endOk) out.push(i);
    from = i + 1;
  }
  return out;
}

// True bila `term` muncul minimal sekali sebagai kata utuh.
const containsTerm = (hay: string, term: string): boolean => findTerm(hay, term).length > 0;

// Peta alias -> nama tampilan (`Map` = kamus kunci-nilai). Dibangun dari `SKILL_DICTIONARY`: destructuring `[name, ...aliases]` memisahkan nama dan sisanya (rest); nama dan alias sama-sama dinormalkan lalu dipetakan ke nama tampilan. Alias "golang" ditambahkan khusus.
const ALIAS_TO_NAME = new Map<string, string>();
for (const [name, ...aliases] of SKILL_DICTIONARY) {
  for (const a of [name, ...aliases]) ALIAS_TO_NAME.set(normalize(a), name);
}
ALIAS_TO_NAME.set(GO_ALIAS, "Go");
// Daftar semua alias, terpanjang dulu (`sort((a, b) => b.length - a.length)`), supaya "react native" ditemukan sebelum "react" dan hit pendek di dalam hit panjang bisa dibuang.
/** Alias terpanjang lebih dulu, supaya "react native" menelan "react". */
const ALIASES_LONGEST_FIRST = [...ALIAS_TO_NAME.keys()].sort((a, b) => b.length - a.length);

/**
 * Satu kemunculan skill kamus dalam teks: posisi mulai, posisi akhir, dan nama tampilan.
 */
interface Hit {
  start: number;
  end: number;
  name: string;
}

/**
 * Nama skill kamus yang disebut dalam `hay` (sudah dinormalkan).
 *
 * Langkah: untuk tiap alias (terpanjang dulu) kumpulkan semua posisi kemunculan; buang hit yang seluruhnya berada di dalam hit lain yang lebih panjang (`hits.some(...)`: kontainmen, mis. "react" di dalam "react native"); urutkan menurut posisi; ambil nama unik lewat `new Set(...)` lalu `[...set]`.
 * `ALIAS_TO_NAME.get(alias)!` = tanda seru (non-null assertion) memberi tahu TypeScript hasilnya pasti ada.
 * Efek samping: tidak ada.
 * Kalau diubah: tanpa pembuangan hit bersarang, lowongan "React Native" dihitung mensyaratkan skill React dan React Native sekaligus.
 */
/** Nama skill kamus yang disebut `hay` (sudah dinormalkan); hit di dalam hit yang lebih panjang dibuang. */
function dictionarySkills(hay: string): string[] {
  const hits: Hit[] = [];
  for (const alias of ALIASES_LONGEST_FIRST) {
    for (const start of findTerm(hay, alias)) hits.push({ start, end: start + alias.length, name: ALIAS_TO_NAME.get(alias)! });
  }
  const kept = hits.filter(
    (h) => !hits.some((o) => o !== h && o.start <= h.start && o.end >= h.end && o.end - o.start > h.end - h.start),
  );
  return [...new Set(kept.sort((a, b) => a.start - b.start).map((h) => h.name))];
}

// ---- padanan skill profil berbahasa Indonesia (BL-004) ------------------------------------------------

// STATUS BL-004: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/matchScoreIndonesianBl004.test.ts) | E2E BELUM
/**
 * Padanan istilah skill profil berbahasa Indonesia ke istilah Inggris yang dipakai lowongan. Kunci: istilah
 * Indonesia (huruf kecil, tanpa tanda baca). Nilai: istilah Inggris kanonik.
 *
 * Tanpa padanan, "Kemampuan Analitis" di CV Indonesia tidak cocok dengan "Data Analysis" di lowongan, sehingga skor
 * CV berbahasa Indonesia lebih rendah dari CV berbahasa Inggris yang isinya sama (BL-004). Kamus di atas sudah memuat
 * padanan untuk komunikasi, kerja sama tim, desain grafis, penulisan konten, dan analisis data; di sini hanya yang
 * belum ada. Daftar ini sengaja kecil dan dikurasi, dan hanya dipakai di sisi profil: cara lowongan dibaca tidak
 * berubah, jadi skor untuk istilah Inggris tetap sama.
 */
// Pemetaan istilah Indonesia ke Inggris (BL-004), dipakai hanya di sisi profil. Kunci: istilah Indonesia huruf kecil; nilai: istilah Inggris kanonik. `Readonly<Record<string, string>>` = objek hanya-baca kunci teks, nilai teks. Daftar sengaja kecil dan dikurasi.
const ID_SKILL_ALIASES: Readonly<Record<string, string>> = {
  "kemampuan analitis": "data analysis",
  "kemampuan analisis": "data analysis",
  "kemampuan analisa": "data analysis",
  "keterampilan analitis": "data analysis",
  "analisa data": "data analysis",
  "manajemen proyek": "project management",
  "manajemen projek": "project management",
  "pengelolaan proyek": "project management",
  "pemrograman": "programming",
  "basis data": "database",
  "pengujian perangkat lunak": "software testing",
  "pengujian software": "software testing",
  "pengembangan perangkat lunak": "software development",
  "pengembangan web": "web development",
  "analisis bisnis": "business analysis",
  "manajemen risiko": "risk management",
};

/**
 * Istilah Inggris kanonik untuk istilah Indonesia yang disebut `n` sebagai kata utuh. Mengulang `Object.entries(ID_SKILL_ALIASES)`; `Set` membuang duplikat. Dipakai `profileEntries` untuk menambah entri padanan.
 */
/** Istilah Inggris kanonik (sudah dinormalkan) untuk istilah Indonesia yang disebut `n` (sudah dinormalkan) sebagai kata utuh. */
function indonesianAliasTargets(n: string): string[] {
  const out = new Set<string>();
  for (const [key, english] of Object.entries(ID_SKILL_ALIASES)) if (containsTerm(n, key)) out.add(english);
  return [...out];
}

// ---- skill profil -------------------------------------------------------------------------------------

/**
 * Mengumpulkan semua teks dari nilai bentuk apa pun: string -> [string]; array -> digabung rekursif (`flatMap`); objek -> memakai bidang `skill` atau `name` (`o.skill ?? o.name`); selain itu daftar kosong. Membuat pembacaan JSON database yang bentuknya bervariasi menjadi seragam.
 */
function stringsOf(v: unknown): string[] {
  if (Array.isArray(v)) return v.flatMap(stringsOf);
  if (typeof v === "string") return [v];
  if (v && typeof v === "object") {
    const o = v as { skill?: unknown; name?: unknown };
    return stringsOf(o.skill ?? o.name);
  }
  return [];
}

/**
 * Daftar skill profil dari `user_skills.name` dan `work_experiences.skills_used` (jsonb berisi teks; teks berisi koma atau titik koma dipecah).
 *
 * Parameter: `source` (`{ skills, experiences }`, hasil pembacaan Supabase). Nilai kembali: array teks tanpa duplikat (huruf besar-kecil diabaikan, ejaan pertama dipertahankan).
 * Padanan SQL sumber: `SELECT name FROM user_skills WHERE user_id = :u` dan `SELECT skills_used FROM work_experiences WHERE user_id = :u`.
 * Efek samping: tidak ada.
 */
/**
 * Daftar skill profil: `user_skills.name` dan `work_experiences.skills_used` (jsonb berisi teks; teks berisi
 * koma juga dibaca). Tanpa duplikat (huruf besar-kecil diabaikan), ejaan pertama dipertahankan.
 */
export function profileSkillList(source: { skills?: unknown; experiences?: unknown }): string[] {
  const names: string[] = [];
  for (const row of Array.isArray(source.skills) ? source.skills : []) names.push(...stringsOf((row as { name?: unknown } | null)?.name));
  for (const row of Array.isArray(source.experiences) ? source.experiences : []) {
    for (const s of stringsOf((row as { skills_used?: unknown } | null)?.skills_used)) names.push(...s.split(/[,;]/));
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    const t = raw.trim();
    const k = t.toLowerCase();
    if (t && !seen.has(k)) {
      seen.add(k);
      out.push(t);
    }
  }
  return out;
}

/**
 * Satu entri skill profil siap dicocokkan: `raw` (ejaan profil), `n` (bentuk ternormalkan), `canon` (nama kamus bila skill ini ada di kamus).
 */
interface ProfileEntry {
  raw: string;
  n: string;
  /** Nama kamus bila skill ini ada di kamus. */
  canon?: string;
}

/**
 * Mengubah daftar skill profil menjadi entri pencocokan.
 *
 * Langkah: tiap skill dinormalkan (kurang dari 2 karakter dilewati) dan dicari nama kamusnya (`canon`). Bila bukan skill kamus, skill kamus yang disebut DI DALAM teksnya ikut ditambahkan (CV hasil impor sering berhias "SQL Dasar", "Python (Dasar)"; blok ini BEKU, terbukti pada data production UAT-002).
 * Istilah Indonesia ikut dibaca sebagai padanan Inggrisnya (BL-004) dengan entri tambahan; entri asli tetap ada. "CI/CD" dibaca utuh bila itu alias kamus, selain itu teks dipecah per "/" ("HTML/CSS" menjadi dua).
 * Fungsi dalam `push(raw)` menambah entri ke `out`.
 * Efek samping: tidak ada. Kalau diubah: blok beku jangan disentuh; mengubah pemecahan "/" mengubah cara skill gabungan dihitung.
 */
function profileEntries(skills: readonly string[]): ProfileEntry[] {
  const out: ProfileEntry[] = [];
  const push = (raw: string) => {
    const n = normalize(raw);
    if (n.length < 2) return;
    const canon = ALIAS_TO_NAME.get(n) ?? PROFILE_ONLY_ALIASES[n];
    out.push({ raw: raw.trim(), n, canon });
    // BEKU sejak 2026-12-02 (UAT-002): terbukti dengan data production responden (lama 0%, baru 33-80%,
    // Skripsi/Data-Uji/2026-12-02-uji-skor-kecocokan-UAT-002.txt). Tes penjaga: tests/matchScore.test.ts "UAT 2 Desember 2026".
    // UAT 2 Desember 2026: skill profil hasil impor CV sering berhias ("SQL Dasar", "Python (Dasar)",
    // "Microsoft Excel (Chart"). Teks utuhnya tidak sama dengan alias kamus, jadi kecocokan jadi 0%.
    // Skill kamus yang disebut di dalam teks itu ikut dihitung.
    if (!canon) for (const name of dictionarySkills(n)) out.push({ raw: name, n: normalize(name), canon: name });
    // STATUS BL-004: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/matchScoreIndonesianBl004.test.ts) | E2E BELUM
    // Istilah Indonesia ("Kemampuan Analitis", "Manajemen Proyek") ikut dibaca sebagai padanan Inggrisnya ("Data Analysis",
    // "Project Management"). Entri aslinya tetap ada; entri padanan memakai ejaan profil supaya yang tampil tetap skill pengguna.
    for (const english of indonesianAliasTargets(n)) out.push({ raw: raw.trim(), n: english, canon: ALIAS_TO_NAME.get(english) });
  };
  for (const raw of skills) {
    const whole = normalize(raw);
    // "CI/CD" dibaca utuh; "HTML/CSS" dipecah menjadi HTML dan CSS.
    if (ALIAS_TO_NAME.has(whole)) push(raw);
    else for (const part of raw.split("/")) push(part);
  }
  return out;
}

/**
 * True bila daftar skill punya minimal satu entri yang bisa dipakai menghitung (bukan kosong, bukan hanya spasi dan satu huruf).
 */
/** Apakah daftar ini punya skill yang bisa dipakai menghitung (bukan kosong atau hanya spasi dan satu huruf). */
export function hasUsableSkills(skills: readonly string[]): boolean {
  return profileEntries(skills).length > 0;
}

// ---- skill yang disebut lowongan ----------------------------------------------------------------------

/**
 * Regex kata yang menandakan sebuah butir BUKAN skill: kata pengalaman/usia/domisili/gaji, dokumen lamaran (CV, KTP, ijazah, portofolio), frasa keterangan ("diutamakan", "nilai plus", "preferred"). `\b(...|...)\b` = salah satu kata sebagai kata utuh; flag `i` = abaikan huruf besar kecil.
 * Dua komentar lama di atasnya menjelaskan asal temuannya (uji klik 20 dan 21 November 2026).
 */
// Dokumen lamaran (CV, portofolio, KTP, ijazah) juga bukan skill: tag Dealls "CV Terbaru" (uji klik 20 November 2026).
// Frasa keterangan ("Berpengalaman diutamakan", "Minimal S1", "Nilai plus") juga bukan skill: JobStreet menaruhnya
// di daftar tag lowongan (uji klik 21 November 2026, temuan 23).
const NOT_A_SKILL = /\b(tahun|years?|pengalaman|berpengalaman|experienced?|experience|minimal|maksimal|usia|umur|domisili|fresh graduate|lulusan|gaji|salary|cv|resume|portofolio|portfolio|ktp|ijazah|transkrip|sim|diutamakan|diprioritaskan|dibutuhkan|diharapkan|dipertimbangkan|preferred|required|nilai plus|nilai tambah|lebih disukai|a plus)\b/i;

// Himpunan kata peran (administrasi, marketing, customer service, dst.). `new Set([...])` = himpunan untuk pencarian cepat. Kata ini di judul tidak dihitung sebagai skill bila tidak disebut ulang di deskripsi/requirements; lihat komentar lama di atas.
/**
 * Kata peran pada judul lowongan ("Staf Administrasi", "Marketing", "Customer Service") bukan skill yang harus
 * dimiliki pelamar bila tidak disebut ulang di deskripsi, requirements, atau skill_matches. Tanpa pengecualian ini,
 * kandidat yang memenuhi satu-satunya skill teknis yang diminta tetap mendapat skor 50 persen.
 */
const ROLE_ONLY_TERMS = new Set([
  "administrasi", "administration", "admin", "administrator", "marketing", "pemasaran",
  "operasional", "operations", "customer service", "layanan pelanggan", "sales", "penjualan",
  "akuntansi", "accounting", "keuangan", "finance", "hr", "sdm", "sumber daya manusia",
  "manajemen", "management", "staf", "staff", "konsultan", "consultant",
]);
// Regex awal kalimat persyaratan ("Mampu bekerja mandiri", "Memiliki kemampuan ..."): `^(?:a|b|c)\b` = diawali salah satu kata ini. Butir seperti itu kalimat, bukan nama skill.
// Kalimat persyaratan yang dipotong pendek ("Mampu bekerja mandiri", "Memiliki kemampuan analisa") bukan nama skill.
const SENTENCE_START = /^(?:memiliki|mampu|dapat|bisa|bersedia|harus|wajib|mau|senang|suka|bertanggung jawab|able to|ability to|must|have|having|willing|responsible for)\b/i;

// Regex nama skill sah yang memuat angka: standar dan sertifikasi (ISO 27001, SOC 2, PCI DSS, NIST 800-53, ITIL, COBIT, TOGAF). `(?:...)` = kelompok tanpa penangkapan; `?` = opsional; `\d{4,5}` = 4 sampai 5 digit; `\s?` = spasi opsional.
/**
 * Nama skill sah yang memuat angka: standar dan sertifikasi (ISO 27001, SOC 2, PCI DSS 4.0, NIST 800-53, ITIL 4, COBIT 2019)
 * Versi teknologi (Web3, Vue 3) tetap ditangani lewat allowDigits untuk skill profil. Tanpa daftar ini syarat lowongan
 * bidang compliance dan keamanan terbuang dari skor kecocokan (temuan audit 25 November 2026). Angka lain ("3 tahun", "S1", "IPK 3.0") tetap ditolak.
 */
const DIGIT_SKILL =
  /^(?:iso(?:\/iec)?\s?\d{4,5}(?::\d{4})?|iec\s?\d{4,5}|soc\s?[123](?:\s?type\s?(?:i{1,2}|[12]))?|pci[\s-]?dss(?:\s?v?\d(?:\.\d)?)?|nist(?:\s?(?:sp|csf))?\s?\d{3}(?:-\d{1,3})?|nist\s?csf\s?\d(?:\.\d)?|itil\s?v?\d|cobit\s?(?:\d{1,4})|togaf\s?\d{1,2})$/i;

/**
 * Membuang tag HTML dan entitas dari teks: `/<[^>]*>/g` (dari "<" sampai ">") diganti spasi, dan `/&[a-z]+;|&#\d+;/gi` (entitas seperti "&amp;" atau "&#39;") diganti spasi.
 */
function stripHtml(text: string): string {
  return text.replace(/<[^>]*>/g, " ").replace(/&[a-z]+;|&#\d+;/gi, " ");
}

/**
 * Membersihkan satu butir menjadi istilah skill, atau menolaknya.
 *
 * Parameter: `raw` (`unknown`), `allowDigits` (bawaan false). Nilai kembali: teks skill bersih, atau `null` bila bukan nama skill.
 * Pembersihan: buang tanda daftar di awal (`-`, bullet, `*`, spasi), awalan "atau/dan/or/and", dan tanda baca di akhir.
 * Penolakan (return null): kosong, lebih dari 40 karakter atau lebih dari 4 kata; tanpa huruf; memuat angka bila `allowDigits` false (kecuali pola `DIGIT_SKILL`); cocok `NOT_A_SKILL` atau `SENTENCE_START`; memuat "bidang terkait/sejenis/related field"; berhuruf kapital semua dengan spasi
 * (judul bagian, kecuali pola tertentu); memuat koma (daftar sifat).
 * Efek samping: tidak ada.
 * Kalau diubah: melonggarkan aturan ini membuat kalimat persyaratan ikut dihitung sebagai skill dan menurunkan skor secara palsu.
 */
/**
 * Istilah skill yang bersih, atau null bila teks ini bukan nama skill: kalimat, frasa keterangan, judul bagian,
 * angka, atau daftar sifat. Dipakai untuk membaca requirements lowongan dan untuk menyaring "Skill yang Disorot".
 * `allowDigits` melonggarkan aturan angka, hanya untuk penyaringan yang hasil akhirnya pasti skill profil
 * (nama skill sah bisa berangka: "Web3", "Vue3").
 */
export function cleanSkillTerm(raw: unknown, allowDigits = false): string | null {
  if (typeof raw !== "string") return null;
  const t = raw
    .trim()
    .replace(/^[-•*\s]+/, "")
    .replace(/^(?:atau|dan|serta|or|and)\s+/i, "")
    .replace(/[.;:\s]+$/, "")
    .trim();
  if (!t || t.length > 40 || t.split(/\s+/).length > 4) return null;
  if (!/[a-z]/i.test(t) || (!allowDigits && /\d/.test(t) && !DIGIT_SKILL.test(t)) || NOT_A_SKILL.test(t) || SENTENCE_START.test(t)) return null;
  // sisa kalimat seperti "atau bidang terkait" bukan skill
  if (/\bbidang terkait\b|\brelated (?:field|area)s?\b|\bsejenis\b/i.test(t)) return null;
  // judul bagian berhuruf kapital semua ("IT SYSTEM DEVELOPMENT") bukan skill; singkatan pendek (SQL, TKJ) tetap lolos
  if (t.includes(" ") && t === t.toUpperCase() && !DIGIT_SKILL.test(t) && !/^(?:PCI DSS|AWS IAM|GCP IAM)$/.test(t)) return null;
  // butir berkoma seperti "Responsible, proactive, and reliable" adalah kalimat sifat, bukan satu skill
  if (t.includes(",")) return null;
  return t;
}

/**
 * Skill yang ditulis eksplisit: butir `requirements` yang pendek, dan baris "Requirements: A, B, C" (atau Persyaratan, Kualifikasi, Kompetensi, Keahlian, Skills) di deskripsi.
 *
 * Regex `lists` = `/\b(?:requirements?|persyaratan|...)[ \t]*[:：][ \t]*([^\n]+)/gi`: kata label, spasi/tab opsional, titik dua (biasa atau lebar penuh), lalu SATU baris isi (`[^\n]+` = sampai akhir baris, ditangkap sebagai grup 1). Daftar harus di baris yang sama dengan labelnya.
 * Isi baris dipotong di akhir kalimat (`split(/\.\s/)[0]`, titik lalu spasi; "Node.js" tidak terpotong) lalu dipecah di koma, titik koma, bullet, garis tegak, atau kata "dan/and". `matchAll` mengulang semua kecocokan.
 * Efek samping: tidak ada.
 */
/** Skill yang ditulis eksplisit: item requirements yang pendek, dan baris "Requirements: A, B, C" di deskripsi. */
function explicitTerms(requirements: string[], description: string): string[] {
  const out: string[] = [];
  const add = (raw: string) => {
    const t = cleanSkillTerm(raw);
    if (t) out.push(t);
  };
  for (const r of requirements) add(r);
  // Daftar harus di baris yang sama dengan labelnya. "Kualifikasi:" yang diikuti baris baru berisi kalimat
  // (uji klik 20 November 2026, lowongan JobStreet) tidak boleh dipecah menjadi skill.
  const lists = /\b(?:requirements?|persyaratan|kualifikasi|kompetensi|keahlian|skills?)[ \t]*[:：][ \t]*([^\n]+)/gi;
  for (const m of description.matchAll(lists)) {
    // daftar berhenti di akhir kalimat (titik lalu spasi); "Node.js" tidak terpotong
    const list = m[1].split(/\.\s/)[0];
    for (const part of list.split(/[,;•|]|\s+(?:dan|and)\s+/i)) add(part);
  }
  return out;
}

/**
 * Menghitung kecocokan satu lowongan dengan skill profil. INTI file ini.
 *
 * Parameter: `job` (judul, deskripsi, requirements, skill_matches), `profileSkills` (daftar teks). Nilai kembali: `JobMatch`.
 * Langkah:
 * 1. Entri profil dari `profileEntries`; kosong -> status `no-profile-skills`.
 * 2. Siapkan teks: `hay` (judul + deskripsi + requirements + skill_matches, ternormalkan) dan `bodyHay` (tanpa judul).
 * 3. `found` = peta skill lowongan -> `{ label, covered }`. Sumber 1: skill kamus di `hay` (kata peran yang hanya ada di judul dilewati). Sumber 2: istilah eksplisit (`explicitTerms`) yang belum diwakili skill kamus dan bukan potongan judul; `covered` bila ada skill profil non-kamus yang sama/terkandung.
 *    Sumber 3: skill profil non-kamus yang disebut langsung di teks lowongan.
 * 4. Tidak ada skill lowongan -> status `no-job-skills`.
 * 5. `matched` = yang `covered`, `missing` = sisanya, `score = Math.round(matched / total * 100)`.
 * Efek samping: tidak ada.
 * Kalau diubah: mengubah pembagi atau cara `covered` dihitung langsung menggeser skor semua lowongan; jangan ubah tanpa memperbarui tes.
 */
export function computeMatch(job: MatchJobInput, profileSkills: readonly string[]): JobMatch {
  const entries = profileEntries(profileSkills);
  if (entries.length === 0) return { status: "no-profile-skills", score: null, matched: [], missing: [], total: 0 };

  const description = stripHtml(typeof job.description === "string" ? job.description : "");
  const requirements = stringsOf(job.requirements);
  const title = typeof job.title === "string" ? job.title : "";
  const hay = normalize([title, description, ...requirements, ...stringsOf(job.skill_matches)].join(" \n "));
  const bodyHay = normalize([description, ...requirements, ...stringsOf(job.skill_matches)].join(" \n "));
  const titleN = normalize(title);

  // Himpunan nama kamus yang dimiliki profil (huruf kecil). `flatMap` + `[]` membuang entri tanpa nama kamus.
  const profileCanon = new Set(entries.flatMap((e) => (e.canon ? [e.canon.toLowerCase()] : [])));
  // Kunci -> `{ label, covered }`. `Map` mempertahankan urutan penambahan, jadi urutan skill di hasil mengikuti urutan ditemukan.
  // kunci -> { label, covered }; Map mempertahankan urutan ditemukan
  const found = new Map<string, { label: string; covered: boolean }>();

  // Sumber 1: skill kamus. Kata peran seperti "Administrasi" yang hanya ada di judul tidak dihitung sebagai skill yang harus dimiliki.
  for (const name of dictionarySkills(hay)) {
    const canonical = normalize(name);
    if (ROLE_ONLY_TERMS.has(canonical) && containsTerm(titleN, canonical) && !containsTerm(bodyHay, canonical)) continue;
    found.set(name.toLowerCase(), { label: name, covered: profileCanon.has(name.toLowerCase()) });
  }

  // Sumber 2: istilah eksplisit di luar kamus.
  for (const term of explicitTerms(requirements, description)) {
    const n = normalize(term);
    // istilah yang sudah memuat skill kamus diwakili oleh skill kamus itu, supaya tidak dihitung dua kali
    if (!n || found.has(n) || dictionarySkills(n).length > 0) continue;
    // potongan judul jabatan ("Staf Merchandiser" dari "Staf Merchandiser - Fullstack Developer") adalah peran, bukan skill
    if (titleN && containsTerm(titleN, n)) continue;
    const covered = entries.some((e) => !e.canon && e.n.length >= 3 && (e.n === n || containsTerm(n, e.n) || containsTerm(e.n, n)));
    found.set(n, { label: term, covered });
  }

  // Sumber 3: skill profil di luar kamus yang disebut langsung di teks lowongan, dihitung sudah dimiliki (`covered: true`).
  // skill profil di luar kamus yang disebut langsung di teks lowongan
  for (const e of entries) {
    if (e.canon || e.n.length < 3 || found.has(e.n)) continue;
    if ([...found.keys()].some((k) => containsTerm(k, e.n))) continue;
    if (containsTerm(hay, e.n)) found.set(e.n, { label: e.raw, covered: true });
  }

  const all = [...found.values()];
  if (all.length === 0) return { status: "no-job-skills", score: null, matched: [], missing: [], total: 0 };
  const matched = all.filter((s) => s.covered).map((s) => s.label);
  const missing = all.filter((s) => !s.covered).map((s) => s.label);
  return {
    status: "ok",
    score: Math.round((matched.length / all.length) * 100),
    matched,
    missing,
    total: all.length,
  };
}

/**
 * Versi untuk kartu /jobs: menunda skor (`pending-detail`) saat server masih menunggu detail dan baris masih ringkasan; `null` bila skill profil belum diketahui; selain itu `computeMatch`. Kode BEKU (BL-005).
 */
// STATUS BL-005: SELESAI | unit+integrasi LOLOS (tests/jobDetailStateBl005.test.ts, tests/e2e/jobs-detail-state-bl005.spec.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (Dealls Dexa QA 0%->80% (4/5), SEVIMA -> 57% (4/7), detail-enrich 11/11 dilengkapi, bukti vault 51) | BEKU: jangan ubah
/** Kartu /jobs menunda skor saat server masih menunggu detail dan baris masih berupa ringkasan. */
export function computeJobCardMatch(
  job: MatchJobInput & Pick<JobDetailInput, "detail_state">,
  profileSkills: readonly string[] | null,
): JobMatch | null {
  if (isPendingDetail(job)) {
    return { status: "pending-detail", score: null, matched: [], missing: [], total: 0 };
  }
  return profileSkills === null ? null : computeMatch(job, profileSkills);
}

/**
 * Keterangan skor yang jujur tentang dasarnya: "3 dari 5 skill cocok", atau mengapa skor belum ada ("Skor menunggu detail", teks profil kosong, teks lowongan tanpa skill). Kode BEKU (BL-005).
 */
// STATUS BL-005: SELESAI | unit+integrasi LOLOS (tests/jobDetailStateBl005.test.ts, tests/e2e/jobs-detail-state-bl005.spec.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (Dealls Dexa QA 0%->80% (4/5), SEVIMA -> 57% (4/7), detail-enrich 11/11 dilengkapi, bukti vault 51) | BEKU: jangan ubah
/** Keterangan skor yang jujur tentang dasarnya: "3 dari 5 skill cocok", atau mengapa skor belum ada. */
export function matchCaption(m: JobMatch): string {
  if (m.status === "pending-detail") return "Skor menunggu detail";
  if (m.status === "ok") return `${m.matched.length} dari ${m.total} skill cocok`;
  if (m.status === "no-profile-skills") return NO_PROFILE_SKILLS_TEXT;
  return NO_JOB_SKILLS_TEXT;
}

/**
 * Urutan halaman Lowongan: skor tinggi dulu, tanpa skor di akhir, urutan asal dipertahankan bila skor sama (pengurutan stabil lewat indeks `i`).
 *
 * Tipe generik `<T>` = berlaku untuk tipe lowongan apa pun; `scoreOf` fungsi pengambil skor. `(b.s ?? -1) - (a.s ?? -1) || a.i - b.i`: bandingkan skor (null dianggap -1), dan bila selisih 0 (`||` jatuh ke sisi kanan) bandingkan indeks asal.
 * Efek samping: tidak ada (mengembalikan array baru).
 */
/** Urutan halaman Lowongan: skor tinggi dulu, tanpa skor di akhir. Tidak mengubah urutan asal bila skor sama. */
export function sortByMatch<T>(jobs: readonly T[], scoreOf: (job: T) => number | null): T[] {
  return jobs
    .map((job, i) => ({ job, i, s: scoreOf(job) }))
    .sort((a, b) => (b.s ?? -1) - (a.s ?? -1) || a.i - b.i)
    .map((x) => x.job);
}

/**
 * Urutan tepat sesudah "Cari lowongan baru": mengikuti urutan jawaban backend (kecocokan kata kunci), bukan skor skill, karena backend sudah mengurutkan menurut kata kunci. Lowongan tanpa posisi ditaruh di belakang dan diurutkan dengan `sortByMatch`.
 * `jobs.forEach` memisahkan `placed` (punya posisi) dan `rest`; `placed.sort((a, b) => a.pos - b.pos || a.i - b.i)`. Kode BEKU (UAT-022).
 */
// STATUS UAT-022: SELESAI | unit+integrasi LOLOS (tests/searchHintsUiG6.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: "QA intern" Dealls 5 dari 5 kartu QA; "QA Engineer" Remote Greenhouse 0 hasil dengan petunjuk lokasi, bukti vault 51) | BEKU: jangan ubah
/**
 * Urutan kartu tepat sesudah "Cari lowongan baru": mengikuti urutan jawaban backend (kecocokan kata kunci lebih dulu),
 * bukan skor skill profil, karena backend sudah mengurutkan menurut kata kunci yang diketik. `positionOf` mengembalikan
 * posisi lowongan di jawaban backend, atau undefined bila tidak ada di sana; yang tidak punya posisi ditaruh di belakang
 * dan diurutkan seperti biasa (sortByMatch).
 */
export function sortByScanOrder<T>(
  jobs: readonly T[],
  positionOf: (job: T) => number | undefined,
  scoreOf: (job: T) => number | null,
): T[] {
  const placed: Array<{ job: T; pos: number; i: number }> = [];
  const rest: T[] = [];
  jobs.forEach((job, i) => {
    const pos = positionOf(job);
    if (pos === undefined) rest.push(job);
    else placed.push({ job, pos, i });
  });
  placed.sort((a, b) => a.pos - b.pos || a.i - b.i);
  return [...placed.map((x) => x.job), ...sortByMatch(rest, scoreOf)];
}

/**
 * Konteks profil untuk skor urutan: jabatan sekarang, lokasi, dan waktu sekarang (untuk tes).
 */
export interface ProfileRankContext {
  currentTitle?: string | null;
  location?: string | null;
  nowMs?: number;
}

// Satu hari dalam milidetik (24 x 60 x 60 x 1000).
const RANK_DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Persen kata judul profil yang muncul di judul lowongan (0..100), atau null bila salah satu judul kosong. Kata kurang dari 2 huruf diabaikan.
 */
function titleOverlapScore(jobTitle: string | null | undefined, profileTitle: string | null | undefined): number | null {
  const jt = normalize(String(jobTitle ?? ""));
  const pt = normalize(String(profileTitle ?? ""));
  if (!jt || !pt) return null;
  const tokens = pt.split(" ").filter((t) => t.length >= 2);
  if (tokens.length === 0) return null;
  const hits = tokens.filter((t) => containsTerm(jt, t)).length;
  return Math.round((hits / tokens.length) * 100);
}

/**
 * Kecocokan lokasi: remote -> 90; kota profil disebut di lokasi lowongan -> 100; selain itu 25; null bila lokasi profil atau lowongan tidak diketahui. Kata "indonesia" dan kata di bawah 3 huruf diabaikan.
 */
function locationFitScore(
  jobLocation: string | null | undefined,
  workplaceType: string | null | undefined,
  profileLocation: string | null | undefined,
): number | null {
  const pl = normalize(String(profileLocation ?? ""));
  const jl = normalize(String(jobLocation ?? ""));
  const wt = normalize(String(workplaceType ?? ""));
  if (!pl || (!jl && !wt)) return null;
  if (wt === "remote" || /\bremote\b/.test(jl)) return 90;
  const cityTokens = pl.split(" ").filter((t) => t.length >= 3 && t !== "indonesia");
  if (cityTokens.length === 0) return null;
  if (cityTokens.some((t) => containsTerm(jl, t))) return 100;
  return 25;
}

/**
 * Kebaruan lowongan menurut `posted_at`: umur <= 3 hari 100, <= 7 hari 80, <= 14 hari 60, <= 30 hari 35, selain itu 15; null bila tanggal tidak terbaca.
 */
function freshnessFitScore(postedAt: string | null | undefined, nowMs: number): number | null {
  const parsed = Date.parse(String(postedAt ?? ""));
  if (Number.isNaN(parsed)) return null;
  const ageDays = Math.max(0, (nowMs - parsed) / RANK_DAY_MS);
  if (ageDays <= 3) return 100;
  if (ageDays <= 7) return 80;
  if (ageDays <= 14) return 60;
  if (ageDays <= 30) return 35;
  return 15;
}

/**
 * Skor urutan komposit untuk daftar `/jobs` (47.3 P1-04).
 *
 * Menggabungkan skor skill (bobot 0,65), kecocokan judul (0,15), lokasi/remote (0,10), dan kebaruan (0,10). Komponen yang tidak bisa dihitung (null) dibuang dan bobot sisanya dinormalkan (bobot dibagi total bobot yang dipakai). Mengembalikan `null` bila skor skill null, supaya lowongan tanpa dasar skill tetap tampil di belakang
 * (lencana persen di kartu tetap murni dari `computeMatch`). Hasil dibulatkan satu desimal (`Math.round(x * 10) / 10`).
 * Efek samping: tidak ada. Kalau diubah: bobot menentukan seberapa besar judul/lokasi/kebaruan menggeser urutan; skor skill sengaja dominan.
 */
/**
 * Skor urutan komposit ala `rankJobC1` untuk daftar `/jobs` (47.3 P1-04):
 * menggabungkan skor skill jujur (`matchScore`, bobot 0.65) dengan kecocokan judul peran (0.15), lokasi/remote (0.10),
 * dan kebaruan `posted_at` (0.10) dengan redistribusi proporsional. Mengembalikan `null` bila `matchScore` null
 * agar lowongan tanpa dasar skill tetap tampil di belakang (lencana persen di kartu tetap murni dari `computeMatch`).
 */
export function computeJobOrderScore(
  job: { title?: string | null; location?: string | null; workplace_type?: string | null; posted_at?: string | null },
  matchScore: number | null,
  ctx?: ProfileRankContext | null,
): number | null {
  if (matchScore === null) return null;
  const nowMs = ctx?.nowMs ?? Date.now();
  const parts: Array<{ w: number; s: number }> = [{ w: 0.65, s: matchScore }];
  const titleS = titleOverlapScore(job.title, ctx?.currentTitle);
  if (titleS !== null) parts.push({ w: 0.15, s: titleS });
  const locS = locationFitScore(job.location, job.workplace_type, ctx?.location);
  if (locS !== null) parts.push({ w: 0.1, s: locS });
  const freshS = freshnessFitScore(job.posted_at, nowMs);
  if (freshS !== null) parts.push({ w: 0.1, s: freshS });
  const totalW = parts.reduce((acc, p) => acc + p.w, 0);
  const weighted = parts.reduce((acc, p) => acc + p.s * p.w, 0) / totalW;
  return Math.round(weighted * 10) / 10;
}

/**
 * Skill profil (ejaan profil) yang ditunjuk `term`: sama dengan, atau memuat sebagai kata utuh, sebuah skill profil (dan sebaliknya, dua arah). Skill dua huruf seperti "Go" hanya cocok bila sama persis (syarat panjang >= 3 pada pencocokan terkandung).
 */
/**
 * Skill profil (ejaan profil) yang ditunjuk `term`: sama dengan, atau memuat sebagai kata utuh, sebuah skill profil
 * (dan sebaliknya). Aturan yang sama dengan Edge Function generate-application (selectTailoredSkills): "java"
 * tidak cocok dengan "javascript", dan skill profil dua huruf seperti "Go" hanya cocok bila sama persis.
 */
function profileSkillFor(term: string, entries: readonly ProfileEntry[]): string | null {
  const n = normalize(term);
  if (!n) return null;
  const hit = entries.find((e) => e.n === n || (e.n.length >= 3 && containsTerm(n, e.n)) || (n.length >= 3 && containsTerm(e.n, n)));
  return hit ? hit.raw : null;
}

/**
 * Butir yang persis sama dengan sebuah skill profil (huruf besar-kecil dan tanda baca diabaikan), ejaan profil; null bila tidak ada.
 */
/** Butir yang persis sama dengan sebuah skill profil (huruf besar-kecil dan tanda baca diabaikan), ejaan profil; null bila tidak ada. */
function exactProfileSkill(item: unknown, entries: readonly ProfileEntry[]): string | null {
  if (typeof item !== "string") return null;
  const n = normalize(item);
  return n ? (entries.find((e) => e.n === n)?.raw ?? null) : null;
}

/**
 * Daftar "Skill yang Disorot" pada draf lamaran: satu jalur untuk jendela draf, detail dan hitungan kartu di Lamaran Saya, dan `draftToGenerated`, supaya draf yang sama menampilkan daftar yang sama di mana pun.
 *
 * Parameter: `raw` (isi `tailored_skills` draf), `profileSkills` (daftar skill profil; null = belum diketahui), `max` (bawaan 8). Nilai kembali: array teks unik, paling banyak `max`.
 * Langkah per butir: bila skill profil diketahui, butir yang persis sama dengan skill profil lolos tanpa penyaring frasa (nama sah bisa berangka, "Web3"); selain itu butir dibersihkan `cleanSkillTerm` lalu (bila profil diketahui) dipetakan ke ejaan profil lewat `profileSkillFor`. Duplikat dibuang.
 * Bila profil null, hanya penyaring frasa yang berlaku (kalimat persyaratan dibuang). Daftar kosong = profil tanpa skill, hasil kosong.
 * Efek samping: tidak ada.
 * Kalau diubah: tes memastikan hanya ada SATU definisi fungsi ini; menduplikasinya membuat dua tampilan menampilkan daftar berbeda untuk draf yang sama (temuan 34).
 */
/**
 * Daftar "Skill yang Disorot" pada draf lamaran: SATU jalur untuk jendela draf di halaman Lowongan, detail dan
 * hitungan kartu di Lamaran Saya, dan draftToGenerated. Masukannya hanya isi tailored_skills draf itu dan skill
 * profil, jadi draf yang sama selalu menampilkan daftar yang sama di mana pun (temuan 34, uji klik 21 November
 * 2026: jendela di Lowongan memakai hasil computeMatch, yaitu skill profil yang disebut teks lowongan, sedangkan
 * Lamaran Saya memakai tailored_skills; hasilnya Web3 di satu tempat dan Privy Wallet dan Google Gemini di tempat lain).
 *
 * `profileSkills` (daftar skill profil, dari profileSkillList): hanya butir yang sama dengan, atau memuat sebagai
 * kata utuh, sebuah skill profil yang lolos, dan yang tampil adalah ejaan profil tanpa duplikat. Pencocokan
 * dua arah ("Smart Contracts Development" ke skill profil "Smart Contracts", dan "Gemini" ke "Google Gemini")
 * sama dengan Edge Function generate-application (selectTailoredSkills), jadi draf baru dan draf lama diperlakukan
 * sama. Skill dua huruf seperti "Go" hanya cocok bila sama persis: "Go" bukan "Google Gemini". Butir yang persis
 * sama dengan skill profil lolos tanpa penyaring frasa, karena nama skill sah bisa memuat angka ("Web3").
 *
 * null = skill profil belum diketahui, jadi hanya penyaring frasa yang berlaku: kalimat persyaratan lowongan dan
 * frasa keterangan dibuang (temuan 24: "Memiliki kemampuan analisa yang baik" tampil sebagai skill). Daftar kosong =
 * profil tanpa skill, hasilnya kosong.
 */
export function highlightedSkills(raw: unknown, profileSkills: readonly string[] | null = null, max = 8): string[] {
  const entries = profileSkills === null ? null : profileEntries(profileSkills);
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    let t: string | null = entries ? exactProfileSkill(item, entries) : null;
    if (!t) {
      t = cleanSkillTerm(item, entries !== null);
      if (t && entries) t = profileSkillFor(t, entries);
    }
    if (!t) continue;
    if (seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  return out.slice(0, max);
}

/**
 * Daftar "Skill yang diminta lowongan tetapi belum ada di profilmu" pada tab Strategi AI. Isinya perkiraan model bahasa, jadi disaring saat ditampilkan dengan `cleanSkillTerm`: judul jabatan, kalimat persyaratan, dan syarat pendidikan dibuang. Butir yang sama dengan atau terkandung dalam judul lowongan dibuang kecuali skill kamus
 * ("React" pada "React Developer" tetap skill). Duplikat dibuang dan hasil dibatasi `max` (bawaan 8). Efek samping: tidak ada.
 */
/**
 * Daftar "Skill yang diminta lowongan tetapi belum ada di profilmu" pada tab Strategi AI. Isinya perkiraan model
 * bahasa, jadi disaring saat ditampilkan dengan penyaring frasa skill yang sama (cleanSkillTerm): judul jabatan,
 * kalimat persyaratan ("Pengalaman kerja merchandising"), dan syarat pendidikan ("Pendidikan S1 semua jurusan")
 * dibuang (uji klik 21 November 2026, temuan 29). Butir yang sama dengan, atau terkandung dalam, judul lowongan
 * juga dibuang, kecuali skill kamus ("React" pada "React Developer" tetap skill).
 */
export function displaySkillGaps(raw: unknown, jobTitle: unknown = "", max = 8): string[] {
  const titleN = typeof jobTitle === "string" ? normalize(jobTitle) : "";
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const t = cleanSkillTerm(item);
    if (!t) continue;
    const n = normalize(t);
    if (!n || seen.has(n)) continue;
    if (titleN && containsTerm(titleN, n) && dictionarySkills(n).length === 0) continue;
    seen.add(n);
    out.push(t);
  }
  return out.slice(0, max);
}

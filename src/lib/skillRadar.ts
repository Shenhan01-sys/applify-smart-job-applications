/**
 * skillRadar.ts: logika murni untuk "Peta Skill" (grafik radar enam bidang) di halaman /skill-radar.
 *
 * PERAN
 * Pengguna menyimpan skill di tabel `user_skills` (nama, kategori, tingkat 1-5). Grafik radar hanya mengenal enam
 * bidang tetap: Frontend, Backend, UI/UX, Cloud/DevOps, Data/AI, dan Agile/Soft. File ini memetakan tiap skill ke
 * bidang lewat pencocokan kata kunci pada nama dan kategorinya, menghitung tingkat tiap bidang, membandingkannya
 * dengan patokan perkiraan, dan menyiapkan teks ringkas. Tidak ada React dan tidak ada akses database di sini.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh `src/routes/skill-radar.tsx`: halaman itu membaca `user_skills` lewat Supabase, memanggil
 * `buildRadarData(skills)` pada setiap render, lalu memakai `findGaps`, `describeRadar`, `unmatchedSkillLabels`, dan
 * konstanta teks untuk bagian tampilan. `DEMO_SKILLS` hanya dipakai bila `VITE_MOCK_MODE=true`.
 * Tes: `tests/skillRadar.test.ts`.
 *
 * ANALOGI LARAVEL/MYSQL
 * Mirip service class yang menerima koleksi `Skill::where('user_id', $id)->get()` lalu mengelompokkannya dengan
 * `->groupBy(...)` memakai aturan pencocokan sendiri, dan mengembalikan array untuk dikirim ke view Blade/Chart.js.
 * Hasil di sini bukan query SQL; semua dikerjakan di JavaScript terhadap daftar yang sudah dimuat.
 *
 * DAFTAR ISI
 * - `SkillAxis`, `UserSkillRow`, `RadarStatus`, `RadarBuild` : tipe data.
 * - `AXES`                  : enam bidang, patokan perkiraan (`market`), dan kata kunci.
 * - `normalizeText`, `isAlnum`: pembantu pribadi pencocokan teks.
 * - `hasKeyword`            : pencocokan kata utuh atau frasa.
 * - `DEMO_SKILLS`           : data contoh mode demo.
 * - `UNMATCHED_SECTION_TITLE`, `UNMATCHED_SECTION_TEXT` : teks bagian "di luar enam bidang".
 * - `unmatchedSkillLabels`  : nama skill yang tidak masuk bidang, tanpa duplikat.
 * - `buildRadarData`        : fungsi inti pembangun data radar.
 * - `findGaps`              : bidang yang tertinggal dari patokan.
 * - `describeRadar`         : ringkasan teks untuk pembaca layar.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Dari mana angka permintaan pasar (`market`) berasal?"
 *    Dari konstanta yang ditulis tetap di kode, BUKAN dihitung dari data lowongan atau survei. Komentar lama di
 *    bawah menegaskan angkanya hanya "patokan perkiraan"; halaman wajib menyebutnya begitu. Jangan diklaim sebagai
 *    data pasar.
 * 2. "Kenapa pencocokan memakai kata utuh, bukan sekadar `includes`?"
 *    Dengan `includes`, kata kunci "ai" cocok dengan "Blockchain" dan "java" cocok dengan "JavaScript", sehingga
 *    skill salah bidang. `hasKeyword` memeriksa batas kata. Tes memuat kasus-kasus itu.
 * 3. "Bagaimana skala tingkat skill diubah ke persen?"
 *    Bila nilai tertinggi di antara semua skill pengguna paling besar 5, semua nilai dikali 20 (skala 1-5 menjadi
 *    20-100). Bila ada nilai di atas 5, semua nilai dianggap sudah persen. Keputusan ini berlaku untuk seluruh daftar,
 *    bukan per skill.
 * 4. "Kalau satu skill cocok dengan dua bidang?"
 *    Skill itu dihitung di kedua bidang (tingkat bidang diambil dari skill dengan nilai tertinggi), tetapi
 *    `matchedCount` menghitungnya sekali.
 */

/**
 * Pemetaan skill pengguna (`user_skills`) ke enam bidang pada Peta Skill. Murni dan tanpa impor, supaya bisa dites.
 *
 * `marketDemand` adalah patokan perkiraan yang tetap di kode ini. Angkanya bukan hasil hitung dari data lowongan
 * atau survei, jadi halaman harus menyebutnya "patokan perkiraan", bukan "permintaan pasar".
 */
/*
 * Satu sumbu (bidang) pada grafik radar. `userLevel` dan `marketDemand` dalam persen (0-100). `?` pada
 * `matchedSkills` berarti opsional: data contoh `DEMO_SKILLS` tidak memilikinya.
 */
export interface SkillAxis {
  id: number; // nomor sumbu
  name: string; // nama bidang
  userLevel: number; // tingkat skill pengguna 0 sampai 100
  marketDemand: number; // patokan permintaan pasar 0 sampai 100
  matchedSkills?: string[]; // nama skill pengguna yang masuk bidang ini
}

/*
 * Bentuk satu baris `user_skills` yang dibaca halaman (select name, category, proficiency_level). Semua properti
 * opsional dan boleh null karena kolom database bisa kosong; `proficiency_level` boleh angka atau teks angka
 * (diperiksa lewat `Number(...)` saat dipakai).
 */
export interface UserSkillRow {
  name?: string | null; // nama skill
  category?: string | null; // kategori skill
  proficiency_level?: number | string | null; // tingkat penguasaan (1 sampai 5)
}

/**
 * Kata kunci tiap bidang. Dicocokkan sebagai kata utuh atau frasa (lihat hasKeyword), bukan potongan kata, jadi
 * bentuk lain yang dulu tertangkap sebagai awalan ("front", "prototyp", "tensor") ditulis eksplisit di sini.
 * Daftar diperluas 21 November 2026: profil nyata dengan "Google Gemini", "Web3", dan "Privy Wallet" tidak masuk bidang mana pun,
 * jadi radar tidak tampil. Kata tunggal yang ambigu sengaja tidak dipakai ("wallet", "model", "bot", "agent").
 */
/*
 * Rincian AXES. Isi tiap elemen: `name` = nama bidang di grafik; `market` = patokan perkiraan tetap (0-100);
 * `kw` = daftar kata kunci (huruf kecil). `as const` di akhir membuat seluruh daftar menjadi "readonly literal":
 * tipe `kw` menjadi daftar teks tetap yang tidak boleh diubah, dan urutan elemen (indeks 0..5) terkunci. Urutan
 * ini dipakai sebagai nomor sumbu (`id: i + 1`) di `buildRadarData`.
 * Kalau diubah: menambah kata kunci memperluas skill yang tertangkap bidang itu; menghapus kata kunci membuat
 * skill terkait jatuh ke daftar "di luar enam bidang". Mengubah `market` langsung menggeser garis patokan dan
 * hasil `findGaps` (angka ini bukan data pasar). Menambah/menghapus bidang mengubah jumlah sumbu radar dan teks
 * `UNMATCHED_SECTION_TEXT` yang menyebut "enam bidang" ikut menjadi tidak benar.
 */
export const AXES = [
  { name: "Frontend", market: 90, kw: ["frontend", "front end", "react", "reactjs", "vue", "vuejs", "css", "css3", "html", "html5", "javascript", "typescript", "tailwind", "tailwindcss", "next.js", "nextjs", "svelte", "angular"] }, // bidang antarmuka web, patokan pasar 90, dengan kata kuncinya
  { name: "Backend", market: 80, kw: ["backend", "back end", "node", "nodejs", "api", "server", "golang", "java", "python", "php", "rest", "restful", "graphql", "web3", "blockchain", "solidity", "smart contract", "ethereum", "express", "django", "laravel", "spring"] }, // bidang server dan API, patokan pasar 80
  { name: "UI/UX", market: 70, kw: ["ux", "ui/ux", "ux/ui", "design", "designer", "figma", "wireframe", "prototype", "prototyping", "user research", "usability"] }, // bidang desain antarmuka dan pengalaman pengguna, patokan 70
  { name: "Cloud/DevOps", market: 65, kw: ["cloud", "devops", "aws", "gcp", "azure", "docker", "kubernetes", "k8s", "ci/cd", "cicd", "terraform", "vercel", "supabase", "firebase", "linux"] }, // bidang cloud dan DevOps, patokan 65
  { name: "Data/AI", market: 85, kw: ["data", "database", "dataset", "ai", "ml", "machine", "analytic", "analytical", "sql", "mysql", "postgresql", "nosql", "sqlite", "pandas", "tensor", "tensorflow", "llm", "gemini", "openai", "chatgpt", "gpt", "claude", "prompt engineering", "generative ai", "genai", "nlp", "deep learning", "computer vision", "langchain", "rag"] }, // bidang data dan AI, patokan 85
  { name: "Agile/Soft", market: 75, kw: ["agile", "scrum", "communication", "leadership", "soft", "management", "kolaborasi", "teamwork", "problem solving", "presentation", "public speaking", "kerja sama"] }, // bidang metode kerja dan soft skill, patokan 75
] as const; // as const: daftar dibaca sebagai konstanta

/** Huruf kecil; tanda hubung, garis bawah, dan spasi ganda menjadi satu spasi ("Front-End" sama dengan "front end"). */
/*
 * `normalizeText`: seragamkan teks sebelum dicocokkan. Regex `/[\s_-]+/g` = satu atau lebih karakter yang berupa
 * spasi putih (`\s`), garis bawah (`_`), atau tanda hubung (`-`; ditaruh di ujung kurung siku supaya dianggap
 * karakter biasa, bukan rentang). Semuanya diganti satu spasi, sehingga "Front-End" dan "front end" sama.
 * `isAlnum`: apakah karakter `c` huruf kecil a-z atau angka. Parameternya boleh `undefined` (karakter di luar
 * batas teks, misalnya sebelum huruf pertama); itu dianggap BUKAN huruf/angka. Teks sudah huruf kecil saat
 * diperiksa, jadi `[a-z0-9]` cukup.
 */
const normalizeText = (text: string): string => text.toLowerCase().replace(/[\s_-]+/g, " ").trim();
const isAlnum = (c: string | undefined): boolean => c !== undefined && /[a-z0-9]/.test(c); // true bila karakter adalah huruf kecil atau angka

/**
 * Apakah `keyword` ada di `text` sebagai kata utuh atau frasa. "ai" tidak ada di "Blockchain" dan "java" tidak
 * ada di "JavaScript", tetapi "AI/ML" dan "Java Spring" cocok. Batas kata hanya diperiksa di sisi yang berupa
 * huruf atau angka, jadi kata kunci bersimbol seperti "c++", "node.js", atau "ci/cd" tetap bekerja. Kata kunci
 * sepanjang 3 karakter ke atas boleh diikuti "s" untuk jamak ("APIs", "servers").
 */
/*
 * Rincian hasKeyword. Parameter: `text` = teks yang dicari (nama + kategori skill); `keyword` = kata kunci.
 * Nilai kembali: true bila kata kunci muncul sebagai kata utuh/frasa di teks.
 * Langkah kerja:
 * 1. Normalkan teks (`hay` = jerami) dan kata kunci (`term`). Kata kunci kosong -> false.
 * 2. Loop tak berujung `for (;;)` (setara `while (true)`): cari kemunculan `term` mulai posisi `from`
 *    dengan `indexOf`. Tidak ketemu (-1) -> false, selesai.
 * 3. `startOk`: batas kiri sah bila huruf pertama kata kunci BUKAN alnum, atau karakter tepat sebelum kemunculan
 *    bukan alnum. `endOk`: aturan serupa untuk sisi kanan. `hay[i - 1]` pada i = 0 menghasilkan undefined, yang
 *    dianggap bukan alnum, jadi awal teks otomatis dianggap batas sah.
 * 4. Pengecualian jamak: bila batas kanan gagal tetapi kata kunci 3 karakter ke atas, dan karakter berikutnya
 *    adalah "s" yang sesudahnya batas, tetap dianggap cocok (contoh: "APIs" cocok dengan "api").
 * 5. Bila kedua sisi sah -> true. Bila tidak, geser `from = i + 1` dan cari kemunculan berikutnya.
 * Efek samping: tidak ada. Kasus tepi: kata kunci bersimbol ("c++", "ci/cd", "node.js") bekerja karena batas hanya
 * diperiksa pada sisi yang berupa huruf/angka.
 * Kalau diubah: mengganti dengan `hay.includes(term)` membuat "ai" cocok dengan "Blockchain" dan "java" dengan
 * "JavaScript" (skill salah bidang). Menghapus `from = i + 1` membuat loop tak berhenti bila kemunculan pertama
 * ditolak (loop selamanya mencari di posisi yang sama).
 */
export function hasKeyword(text: string, keyword: string): boolean {
  const hay = normalizeText(text); // teks dinormalkan
  const term = normalizeText(keyword); // kata kunci dinormalkan
  if (!term) return false; // kata kunci kosong: tidak cocok
  let from = 0; // mulai mencari dari awal teks
  for (;;) { // ulangi sampai ketemu atau habis
    const i = hay.indexOf(term, from); // cari kata kunci mulai posisi from
    if (i < 0) return false; // tidak ditemukan lagi: false
    const end = i + term.length; // posisi akhir temuan
    const startOk = !(isAlnum(term[0]) && isAlnum(hay[i - 1])); // awal temuan tidak menempel pada huruf atau angka lain
    let endOk = !(isAlnum(term[term.length - 1]) && isAlnum(hay[end])); // akhir temuan tidak menempel pada huruf atau angka lain
    if (!endOk && term.length >= 3 && hay[end] === "s" && !isAlnum(hay[end + 1])) endOk = true; // boleh diakhiri huruf s (bentuk jamak) bila kata kunci minimal 3 huruf
    if (startOk && endOk) return true; // batas kata terpenuhi: cocok
    from = i + 1; // lanjut cari satu karakter sesudah posisi ini
  }
}

/** Data contoh, hanya dipakai di mode demo eksplisit (VITE_MOCK_MODE=true). */
// Data contoh tetap untuk mode demo (`VITE_MOCK_MODE=true`); tidak dipakai di production. Pada data nyata, grafik
// kosong ditampilkan sebagai status "empty"/"unmatched", bukan memakai angka karangan ini.
export const DEMO_SKILLS: SkillAxis[] = [
  { id: 1, name: "Frontend", userLevel: 85, marketDemand: 90 }, // data contoh untuk mode demo: frontend
  { id: 2, name: "Backend", userLevel: 55, marketDemand: 80 }, // data contoh: backend
  { id: 3, name: "UI/UX", userLevel: 40, marketDemand: 70 }, // data contoh: desain
  { id: 4, name: "Cloud/DevOps", userLevel: 25, marketDemand: 65 }, // data contoh: cloud
  { id: 5, name: "Data/AI", userLevel: 55, marketDemand: 85 }, // data contoh: data
  { id: 6, name: "Agile/Soft", userLevel: 90, marketDemand: 75 }, // data contoh: soft skill
];

/*
 * Status hasil `buildRadarData`: "empty" (tidak ada skill), "unmatched" (ada skill tetapi tidak satu pun masuk ke enam
 * bidang, atau semuanya bernilai 0), "ok" (grafik bisa digambar). Komentar JSDoc di dalam union di bawah
 * adalah komentar lama per anggota.
 */
export type RadarStatus =
  /** pengguna belum punya skill sama sekali */
  | "empty"
  /** ada skill, tetapi tidak ada yang cocok dengan enam bidang */
  | "unmatched"
  | "ok"; // ada skill yang cocok

/*
 * Bentuk hasil `buildRadarData`. `data` berisi enam `SkillAxis` bila status "ok", selain itu array kosong.
 * `matchedCount` = jumlah skill unik yang masuk minimal satu bidang.
 */
export interface RadarBuild {
  data: SkillAxis[]; // data grafik radar
  status: RadarStatus; // status hasil
  matchedCount: number; // jumlah skill yang masuk grafik
  /** Skill yang tidak cocok dengan bidang mana pun: tidak ikut grafik, tetapi tetap ditampilkan. */
  unmatched: UserSkillRow[];
}

export const UNMATCHED_SECTION_TITLE = "Skill di luar enam bidang"; // judul bagian skill di luar enam bidang
export const UNMATCHED_SECTION_TEXT = // penjelasan bagian skill di luar enam bidang
  "Peta ini hanya membaca enam bidang: Frontend, Backend, UI/UX, Cloud/DevOps, Data/AI, dan Agile/Soft. Skill di bawah ini tidak masuk ke bidang mana pun, jadi tidak ikut di grafik. Skill ini tetap tersimpan di profilmu dan dipakai untuk menghitung kecocokan lowongan.";

/** Nama skill untuk daftar "di luar enam bidang": tanpa nama kosong dan tanpa duplikat (huruf besar-kecil diabaikan), dengan tingkat 1-5 bila ada. */
/*
 * Rincian unmatchedSkillLabels. Parameter: `skills` = skill yang tidak masuk bidang mana pun (biasanya
 * `RadarBuild.unmatched`). Nilai kembali: daftar teks siap tampil, mis. ["Memasak (4/5)", "Fotografi"].
 * Langkah kerja: (1) untuk tiap skill, ambil nama bersih (`?? ""` bila null, lalu `trim`); (2) kunci duplikat =
 * nama huruf kecil; (3) lewati nama kosong atau yang kuncinya sudah pernah muncul (`Set` = himpunan tanpa
 * duplikat; `seen.has` cek keberadaan); (4) tambahkan " (n/5)" hanya bila tingkatnya bilangan bulat 1-5.
 * Kasus tepi: tingkat bukan angka, pecahan, 0, atau lebih dari 5 -> nama saja tanpa tingkat.
 * Efek samping: tidak ada. Skill duplikat pertama yang menang (urutan masukan terjaga).
 * Kalau diubah: menghapus `seen` membuat skill kembar (mis. "SQL" dan "sql") muncul dua kali di daftar.
 */
export function unmatchedSkillLabels(skills: UserSkillRow[]): string[] {
  const seen = new Set<string>(); // himpunan nama yang sudah muncul
  const out: string[] = []; // wadah hasil
  for (const s of skills) { // tiap skill
    const name = (s.name ?? "").trim(); // nama tanpa spasi tepi
    const key = name.toLowerCase(); // kunci huruf kecil
    if (!name || seen.has(key)) continue; // kosong atau duplikat: lewati
    seen.add(key); // catat nama
    const level = Number(s.proficiency_level); // tingkat penguasaan
    out.push(Number.isInteger(level) && level >= 1 && level <= 5 ? `${name} (${level}/5)` : name); // tambahkan tingkat (n dari 5) bila 1 sampai 5
  }
  return out; // kembalikan daftar
}

/**
 * Membangun data radar dari skill pengguna: inti file ini.
 *
 * Parameter: `skills` = baris `user_skills` pengguna (nama, kategori, tingkat).
 * Nilai kembali: `RadarBuild` { data (enam sumbu atau kosong), status, matchedCount, unmatched }.
 *
 * Langkah kerja:
 * 1. Tanpa skill -> status "empty" (halaman menampilkan ajakan mengisi skill, bukan grafik karangan).
 * 2. Tentukan skala: `maxP` = tingkat tertinggi di seluruh skill (nilai bukan angka dihitung 0). Bila `maxP` <= 5,
 *    semua tingkat dikali 20 (skala 1-5 menjadi persen); bila ada yang di atas 5, nilai dianggap sudah persen.
 * 3. Untuk tiap bidang di `AXES`: pilih skill yang kata kuncinya cocok dengan "nama kategori" (lewat `hasKeyword`),
 *    catat skill itu sebagai terpakai (`used`).
 * 4. Tingkat bidang = tingkat TERTINGGI di antara skill yang cocok, diskalakan, dibatasi paling besar 100, dibulatkan.
 *    Tanpa skill cocok -> 0.
 * 5. `matchedSkills` = nama skill cocok tanpa duplikat (untuk keterangan di halaman).
 * 6. Bila tidak ada bidang yang bertingkat lebih dari 0 -> status "unmatched" (semua skill dilaporkan di
 *    `unmatched`, `data` kosong). Selain itu status "ok", `matchedCount` = jumlah skill yang terpakai, dan
 *    `unmatched` = skill yang tidak terpakai.
 *
 * Kasus tepi: skill yang cocok bidang tetapi tingkatnya kosong/0 menghasilkan tingkat bidang 0; bila SEMUA
 * demikian, status jadi "unmatched" walau kata kuncinya cocok. Satu skill yang cocok dengan dua bidang dihitung di
 * kedua bidang tetapi `matchedCount` menghitungnya sekali (identitas objek yang sama di `Set`).
 * Efek samping: tidak ada; array masukan tidak diubah (`unmatched: [...skills]` adalah salinan).
 *
 * Kalau diubah: mengganti `Math.max(...)` dengan rata-rata membuat tingkat bidang turun bila ada skill dasar
 * di bidang yang sama. Mengubah angka `20` mengacaukan skala persen. Mengganti `maxP <= 5` mengubah kapan nilai
 * dianggap persen.
 */

export function buildRadarData(skills: UserSkillRow[]): RadarBuild { // bangun data radar dari daftar skill pengguna
  if (!skills.length) return { data: [], status: "empty", matchedCount: 0, unmatched: [] }; // tanpa skill: status kosong
  // `Number(x) || 0`: ubah ke angka; NaN (teks bukan angka) dan null menjadi 0. Spread `...array` membongkar
  // elemen array menjadi argumen terpisah untuk `Math.max`. Angka 0 di ujung memastikan hasil tidak -Infinity.
  const maxP = Math.max(...skills.map((s) => Number(s.proficiency_level) || 0), 0);
  // Skala 1-5 diubah ke persen; nilai di atas 5 dianggap sudah persen.
  const norm = (v: number) => (maxP <= 5 ? v * 20 : v);
  // `Set<UserSkillRow>` menyimpan OBJEK skill (dibandingkan berdasarkan identitas objek), jadi satu skill yang
  // cocok dengan banyak bidang tetap dihitung sekali.
  const used = new Set<UserSkillRow>();
  const data: SkillAxis[] = AXES.map((ax, i) => { // satu butir hasil per bidang
    // Padanan SQL kasarnya: skill yang nama/kategorinya mengandung salah satu kata kunci bidang ini (LIKE),
    // tetapi dengan aturan batas kata. `ax.kw.some(...)` = ada minimal satu kata kunci yang cocok.
    const matched = skills.filter((s) => {
      const hay = `${s.name || ""} ${s.category || ""}`; // gabungan nama dan kategori untuk dicari kata kuncinya
      return ax.kw.some((k) => hasKeyword(hay, k)); // cocok bila salah satu kata kunci bidang ada di teks
    });
    matched.forEach((m) => used.add(m)); // tandai skill ini sudah masuk grafik
    // Ternary: ada yang cocok -> ambil tingkat tertinggi, skalakan, batasi 100, bulatkan; kalau tidak -> 0.
    const userLevel = matched.length
      ? Math.round(Math.min(100, norm(Math.max(...matched.map((s) => Number(s.proficiency_level) || 0))))) // tingkat tertinggi diskalakan, dibatasi 100, dibulatkan
      : 0; // tanpa skill yang cocok: 0
    // `new Set(...)` membuang duplikat, `Array.from` mengubahnya lagi menjadi array, `.filter(Boolean)` membuang "".
    const matchedSkills = Array.from(
      new Set(matched.map((m) => (m.name ?? "").trim()).filter(Boolean)), // nama skill yang cocok tanpa duplikat
    );
    // `id: i + 1`: nomor sumbu mulai dari 1 (indeks array mulai dari 0).
    return { id: i + 1, name: ax.name, userLevel, marketDemand: ax.market, matchedSkills };
  });
  // Tidak ada satu bidang pun yang bertingkat > 0 -> grafik tidak bermakna: laporkan "unmatched", jangan gambar.
  if (!data.some((d) => d.userLevel > 0)) return { data: [], status: "unmatched", matchedCount: 0, unmatched: [...skills] };
  return { data, status: "ok", matchedCount: used.size, unmatched: skills.filter((s) => !used.has(s)) }; // hasil akhir dengan skill di luar bidang
}

/** Bidang yang tingkat skill-mu lebih dari 10 poin di bawah patokan, diurutkan dari selisih terbesar. */
/*
 * Rincian findGaps. Parameter: `data` = enam sumbu hasil `buildRadarData`. Nilai kembali: sumbu yang `marketDemand`
 * lebih dari 10 poin di atas `userLevel`, diurutkan dari selisih terbesar ke terkecil.
 * Langkah: (1) `.filter` menyaring sumbu yang tertinggal (>10 poin, jadi selisih tepat 10 TIDAK dihitung);
 * (2) `.sort((a, b) => ...)` mengurutkan turun: pembanding bernilai positif bila selisih b lebih besar dari a,
 * sehingga b tampil lebih dulu. `.filter` membuat array baru, jadi `.sort` tidak mengubah array `data` asli.
 * Efek samping: tidak ada. Kalau diubah: mengganti `+ 10` mengubah ambang kapan sebuah bidang dianggap
 * "perlu ditingkatkan"; membalik `b - a` menjadi `a - b` mengurutkan dari selisih terkecil.
 */
export const findGaps = (data: SkillAxis[]): SkillAxis[] =>
  data // mulai dari data radar
    .filter((s) => s.marketDemand > s.userLevel + 10) // bidang yang permintaan pasarnya melebihi tingkat pengguna lebih dari 10 poin
    .sort((a, b) => b.marketDemand - b.userLevel - (a.marketDemand - a.userLevel)); // urutkan dari kesenjangan terbesar

/** Ringkasan teks untuk pembaca layar dan untuk tabel angka. */
/*
 * Rincian describeRadar. Mengubah enam sumbu menjadi satu kalimat panjang, mis.
 * "Frontend: skill kamu 80 persen, patokan 90 persen; Backend: ...". Dipakai untuk pembaca layar (aksesibilitas)
 * dan tabel angka. `.map` membuat teks per sumbu, `.join("; ")` menyambungnya dengan titik koma.
 * Kalau diubah: teksnya menjadi suara yang dibacakan pembaca layar dan mungkin diperiksa tes.
 */
export const describeRadar = (data: SkillAxis[]): string =>
  data.map((d) => `${d.name}: skill kamu ${d.userLevel} persen, patokan ${d.marketDemand} persen`).join("; "); // satu kalimat per bidang, dipisah titik koma

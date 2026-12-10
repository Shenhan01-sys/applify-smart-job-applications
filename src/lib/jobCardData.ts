/**
 * ============================================================================
 * jobCardData.ts : pembantu "defensif" untuk data kartu lowongan di halaman Lowongan (Job Feed)
 * ============================================================================
 *
 * PERAN FILE
 * Baris tabel `jobs` yang masuk dari scraper dan sumber lowongan tidak membawa hasil analisis AI (skill yang cocok,
 * kesenjangan skill, estimasi gaji, dan sebagainya). Kolom-kolom itu bisa `null`, bisa teks, bisa juga bentuk lain
 * kalau ada sumber yang menulisnya salah. Dulu kartu mengira semuanya selalu ada sehingga halaman crash atau menampilkan
 * angka karangan. File ini berisi fungsi kecil yang SELALU mengembalikan nilai aman (`null` atau daftar kosong) bila
 * datanya tidak ada atau rusak, sehingga kartu cukup menyembunyikan bagian itu. Semuanya fungsi murni tanpa impor,
 * jadi bisa dites langsung oleh `node --test` tanpa bundler.
 *
 * POSISI DI ALUR APPLIFY
 * - Pemakai: src/components/JobCard.tsx (kartu lowongan: `listOrEmpty`, `postedDate`, `radarFromMatches`,
 *   `safeExternalHref`), src/components/AIApplyModal.tsx dan src/components/OffPortalImportModal.tsx (tautan lowongan
 *   lewat `safeExternalHref`), src/lib/jobSafety.ts (`postedDate`), dan src/services/aiApplicationService.ts
 *   (`cleanStringList` untuk daftar dari Edge Function AI).
 * - File ini tidak memanggil file lain dan tidak mengakses database.
 * - Tes: tests/jobFeed.test.ts. Perhatian: tests/jobDetail.test.ts membaca isi file ini sebagai teks untuk memeriksa
 *   komentar lamanya, jadi komentar asli di bawah jangan diubah.
 *
 * ANALOGI LARAVEL / MYSQL
 * Mirip accessor Eloquent yang memberi nilai bawaan aman (`$job->skill_matches ?? []`, `Carbon::parse` yang dibungkus
 * try/catch). `safeExternalHref` setara aturan validasi `url` ditambah daftar skema yang diizinkan di
 * `$request->validate()`, supaya tautan `javascript:` tidak pernah dicetak sebagai `<a href>` (celah XSS).
 * Kolom jsonb di Postgres (skill_matches, ai_actions, dan lainnya) setara kolom JSON di MySQL: isinya bebas bentuk,
 * karena itu perlu divalidasi sebelum dipakai.
 *
 * DAFTAR ISI
 * - scoreOrNull       : angka 0 sampai 100 yang valid, atau null.
 * - listOrEmpty       : selalu array (kosong bila bukan array).
 * - SkillMatchLike / RadarPoint : tipe data skill dan titik grafik radar.
 * - AXES              : enam sumbu grafik radar dan kata kunci pencocokannya.
 * - radarFromMatches  : titik grafik radar dari skill yang benar-benar terukur, atau null.
 * - postedDate        : tanggal yang dicetak di kartu (tanggal posting, cadangan tanggal simpan).
 * - cleanStringList   : membersihkan daftar teks dari keluaran model AI.
 * - safeExternalHref  : tautan http/https yang aman dipakai sebagai `href`.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa `safeExternalHref` hanya menerima http dan https?"
 *    Jawab: `external_url` berasal dari scraper dan klien MCP sehingga bisa berisi `javascript:` atau `data:`. Bila
 *    dipasang sebagai `href`, klik pengguna menjalankan skrip. Dengan `new URL()` kita ambil skemanya lalu menolak
 *    selain http dan https. Panjang dibatasi 2000 karakter agar tautan absurd tidak ikut.
 * 2. "Kenapa `radarFromMatches` mengembalikan null, bukan grafik berisi nol?"
 *    Jawab: grafik nol tetap tampak seperti hasil pengukuran. Lebih jujur tidak menampilkan grafik sama sekali bila
 *    tidak ada skill yang terukur (aturan akademik proyek: jangan menampilkan angka karangan).
 * 3. "Apa yang terjadi bila `scoreOrNull` diberi '85' (teks)?"
 *    Jawab: teks tak kosong diubah dengan `Number()` jadi 85, lalu dibulatkan dan dijepit ke rentang 0 sampai 100.
 *    Teks seperti 'abc' menjadi NaN dan hasilnya null.
 * 4. "Kenapa tidak memakai pustaka validasi seperti zod?"
 *    Jawab: alasan pastinya tidak tercatat di kode; kemungkinan karena kebutuhan validasinya sangat sederhana dan
 *    file ini sengaja tanpa dependensi supaya mudah dites.
 */

/**
 * What a Job Feed card may show for a row of the `jobs` table.
 *
 * Rows ingested from the job sources (backend/services/job-ingest.service.ts) carry no AI analysis. The live
 * `jobs` table has skill_matches, skill_gaps, ai_actions and salary_benchmark columns (they are not in
 * schema.sql), but no flow ever fills them for a real row: only the demo data in mocks/mockData.ts does. The
 * same holds for acceptance_potential, company_culture_score, growth_potential and ai_strategy. The card used
 * to assume all of them were present, which crashed the page for a real row and, for the missing numbers,
 * printed invented defaults. These helpers return `null` or an empty list for what is not there, and the
 * card hides that part.
 *
 * What a real row does get is built elsewhere: the skill analysis comes from lib/matchScore.ts (computeMatch),
 * and the full description, requirements, salary and salary comparison come from the server through
 * lib/jobDetail.ts. skill_matches is only an extra source when a row happens to carry it.
 *
 * Plain TypeScript with no imports, so it runs under `node --test` without a bundler.
 */

/**
 * Mengubah nilai apa pun menjadi skor bulat 0 sampai 100, atau null bila bukan angka yang sah.
 *
 * Parameter: `v` nilai mentah (angka, teks angka, null, undefined, objek, dan lain-lain).
 * Nilai kembali: bilangan bulat 0..100, atau `null` artinya "tidak terukur".
 * Langkah kerja:
 * 1. Bila `v` teks yang tidak kosong, ubah dengan `Number(v)`; selain itu biarkan apa adanya.
 * 2. Bila hasilnya bukan tipe number atau tidak terhingga (NaN, Infinity) -> null.
 * 3. Bulatkan (`Math.round`), lalu jepit ke rentang 0..100 (`Math.max(0, ...)` lalu `Math.min(100, ...)`).
 * Kasus tepi: 150 menjadi 100; -5 menjadi 0; "" (teks kosong) menjadi null; true/false menjadi null.
 * Efek samping: tidak ada. Kalau diubah: bila baris `Number.isFinite` dibuang, NaN bisa lolos dan kartu mencetak "NaN%".
 */
/** A usable 0..100 score; anything else (null, undefined, NaN, text) is "not measured". */
export function scoreOrNull(v: unknown): number | null {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v; // teks angka diubah menjadi angka, kosong tetap apa adanya
  if (typeof n !== "number" || !Number.isFinite(n)) return null; // bukan angka terhingga: tidak ada skor
  return Math.min(100, Math.max(0, Math.round(n))); // bulatkan dan batasi ke 0 sampai 100
}

/**
 * Menjamin hasil selalu array, apa pun isi kolomnya.
 *
 * Generics `<T = unknown>`: pemanggil boleh menyebut tipe elemen yang diharapkan, misalnya
 * `listOrEmpty<string>(job.requirements)` di JobCard.tsx; bila tidak disebut, tipenya `unknown`.
 * `(v as T[])` hanyalah pernyataan tipe untuk kompiler: isi array TIDAK diperiksa elemen demi elemen.
 * Parameter: `v` nilai kolom (mungkin null, teks, objek). Kembali: `v` sendiri bila array, selain itu `[]`.
 * Kalau diubah: bila selalu mengembalikan `v`, memanggil `.map` pada kolom jsonb yang bernilai null akan crash.
 */
/** Always an array: jsonb columns come back as null, a string, or an object when a source wrote them badly. */
export function listOrEmpty<T = unknown>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : []; // array dipakai apa adanya, selain itu kosong
}

/** Bentuk longgar satu entri `skill_matches`: nama skill dan tingkat kecocokan (kedua properti opsional karena data tak dipercaya). */
export interface SkillMatchLike {
  skill?: string; // nama skill
  level?: number; // tingkat penguasaan
}

/** Satu titik grafik radar: nama sumbu (mis. "Tech") dan nilainya 0..100. */
export interface RadarPoint {
  name: string; // nama sumbu
  value: number; // nilai 0 sampai 100
}

/**
 * Enam sumbu grafik radar. `name` adalah label singkat yang tampil di grafik; `key` adalah kata yang dicari di dalam
 * nama skill (contoh: skill bernama "Experience: backend" cocok dengan sumbu "Exp" karena memuat kata "Experience").
 * Urutan array menentukan urutan titik pada grafik. Kalau diubah: menambah atau mengurangi anggota mengubah bentuk
 * grafik (jumlah sudut), dan komponen grafik di JobCard.tsx mengikuti panjang array yang dikembalikan.
 */
const AXES: Array<{ name: string; key: string }> = [
  { name: "Tech", key: "Tech" }, // sumbu teknis
  { name: "Exp", key: "Experience" }, // sumbu pengalaman
  { name: "Edu", key: "Education" }, // sumbu pendidikan
  { name: "Soft", key: "Soft" }, // sumbu soft skill
  { name: "Lang", key: "Language" }, // sumbu bahasa
  { name: "Tools", key: "Tools" }, // sumbu alat
];

/**
 * Menyusun titik grafik radar kecocokan skill HANYA dari skill yang benar-benar terukur.
 *
 * Parameter: `matches` isi kolom `skill_matches` (jsonb; bentuk ideal: array objek `{ skill, level }`).
 * Nilai kembali: array enam `RadarPoint` (satu per sumbu di `AXES`), atau `null` bila tidak ada skill terukur
 * (kartu lalu menyembunyikan grafiknya).
 * Langkah kerja:
 * 1. `listOrEmpty` menjamin array; `.filter` membuang entri kosong atau yang `skill`-nya bukan teks.
 * 2. Daftar kosong -> null (tidak ada grafik, tidak ada angka karangan).
 * 3. Untuk tiap sumbu: cari entri pertama yang nama skill-nya MEMUAT kata kunci sumbu (`includes(key)`), ambil
 *    `level`-nya lewat `scoreOrNull`; bila tidak ada yang cocok, nilai sumbu itu 0.
 * Sintaks: `list.find(...)?.level` = optional chaining, hasilnya undefined bila `find` tidak menemukan apa pun;
 * `?? 0` memberi nilai bawaan 0 bila hasilnya null atau undefined; `m.skill!` (tanda seru) = non-null assertion,
 * aman di sini karena langkah 1 sudah menyaring entri tanpa `skill` teks.
 * Efek samping: tidak ada. Kalau diubah: mengganti `includes` jadi `===` membuat sumbu hanya cocok pada nama skill
 * yang persis sama, sehingga hampir semua sumbu bernilai 0.
 */
/**
 * Radar points from measured skill matches only. No matches = no chart (null), never a chart of
 * made-up numbers. An axis with no match of its own is 0, so the shape shows what was measured.
 */
export function radarFromMatches(matches: unknown): RadarPoint[] | null {
  const list = listOrEmpty<SkillMatchLike>(matches).filter((m) => m && typeof m.skill === "string"); // ambil hanya butir yang punya nama skill berupa teks
  if (list.length === 0) return null; // tanpa butir: tidak ada grafik
  // Destructuring `{ name, key }` di parameter arrow function mengambil dua properti objek sumbu langsung jadi variabel.
  return AXES.map(({ name, key }) => ({
    name, // nama sumbu
    value: scoreOrNull(list.find((m) => m.skill!.includes(key))?.level) ?? 0, // nilai dari skill pertama yang namanya memuat kunci, 0 bila tidak ada
  }));
}

/**
 * Menentukan tanggal yang dicetak di kartu lowongan.
 *
 * Parameter: `row` objek yang boleh memuat `posted_at` (tanggal posting dari sumber) dan `created_at` (kapan baris
 * disimpan Applify); keduanya `unknown` karena data dari database.
 * Nilai kembali: objek `Date` pertama yang valid dengan urutan prioritas posted_at lalu created_at, atau null.
 * Langkah: ulangi untuk tiap kandidat; lewati yang bukan teks atau kosong; buat `new Date(teks)`; pakai bila
 * `getTime()` terhingga (Date tidak valid menghasilkan NaN).
 * Kasus tepi: kedua tanggal rusak -> null (kartu menyembunyikan tanggal). Efek samping: tidak ada.
 * Kalau diubah: urutan kandidat dibalik membuat kartu mencetak tanggal simpan, bukan tanggal posting asli.
 * jobSafety.ts memakai fungsi ini juga, jadi tanggal yang dihitung (mis. lowongan basi) sama dengan yang dicetak.
 */
/** Date to print on the card: the posting date, else the day the row was saved; null when neither is valid. */
export function postedDate(row: { posted_at?: unknown; created_at?: unknown }): Date | null {
  for (const raw of [row.posted_at, row.created_at]) { // coba posted_at lalu created_at
    if (typeof raw === "string" && raw) { // hanya teks tidak kosong
      const d = new Date(raw);
      // `new Date("sembarang")` tidak melempar error, melainkan menghasilkan "Invalid Date" yang getTime()-nya NaN.
      if (Number.isFinite(d.getTime())) return d;
    }
  }
  return null; // tidak ada tanggal valid
}

/**
 * Membersihkan daftar teks dari keluaran model AI (mis. `skillGaps`) menjadi array teks rapi tanpa duplikat.
 *
 * Parameter: `raw` hasil JSON dari Edge Function; seharusnya array teks, tetapi bisa array objek atau sampah.
 * Nilai kembali: array teks yang sudah di-`trim`, tidak kosong, dan unik (urutan kemunculan pertama dipertahankan).
 * Langkah kerja:
 * 1. Bukan array -> `[]`.
 * 2. Tiap elemen: bila teks pakai apa adanya; bila objek ambil `skill`, kalau tidak ada ambil `message`, kalau tidak
 *    ada pakai teks kosong; selain itu (angka, null, dan lainnya) teks kosong.
 * 3. `trim`; masukkan bila tidak kosong dan belum ada di hasil (`out.includes`).
 * Sintaks: `(x as any)` mematikan pengecekan tipe untuk objek yang bentuknya tidak diketahui (dipakai seperlunya
 * karena isi JSON dari model AI memang bebas); `??` memilih nilai kedua bila nilai pertama null atau undefined.
 * Efek samping: tidak ada. Kalau diubah: bila cek duplikat dibuang, daftar kesenjangan skill bisa menampilkan
 * butir yang sama berulang.
 */
/**
 * The Edge Function relays the model's JSON, so a list such as skillGaps may hold strings, objects, or junk.
 * Keep non-empty, unique, trimmed strings (an object contributes its `skill` or `message`).
 */
export function cleanStringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []; // bukan array: kosong
  const out: string[] = []; // wadah hasil
  for (const x of raw) { // tiap butir
    const text = typeof x === "string" ? x : x && typeof x === "object" ? String((x as any).skill ?? (x as any).message ?? "") : ""; // teks langsung, atau kolom skill atau message dari objek
    const t = text.trim(); // buang spasi di tepi
    if (t && !out.includes(t)) out.push(t); // simpan bila tidak kosong dan belum ada
  }
  return out; // kembalikan daftar
}

/**
 * Mengembalikan tautan lowongan yang aman dipasang sebagai `href`, atau null bila tidak aman.
 *
 * Parameter: `raw` nilai `external_url` (tipe unknown). Nilai kembali: URL ternormalisasi (`url.href`) bila skemanya
 * http atau https, selain itu null.
 * Langkah kerja:
 * 1. Bukan teks -> null. 2. `trim`; kosong atau lebih dari 2000 karakter -> null. 3. `new URL(text)` mengurai URL;
 *    teks yang bukan URL valid membuat `new URL` melempar error, ditangkap `catch` dan dijadikan null. 4. Periksa
 *    `url.protocol`: hanya `http:` atau `https:` yang lolos (`javascript:`, `data:`, `file:` ditolak).
 * Efek samping: tidak ada. Catatan: src/lib/manualSubmit.ts punya fungsi `safeJobUrl` dengan isi yang sama persis
 * (duplikasi kecil yang sengaja atau tidak sengaja; alasan pastinya tidak tercatat di kode).
 * Kalau diubah: melonggarkan pemeriksaan protokol membuka celah XSS lewat klik tautan lowongan.
 */
/**
 * Alamat lowongan yang aman dipakai sebagai `href`: hanya http dan https. `external_url` berasal dari scraper dan
 * klien MCP, jadi bisa berisi `javascript:` atau `data:` (temuan BS-P1-02). Selain itu hasilnya null dan kartu
 * tidak menampilkan tautan.
 */
export function safeExternalHref(raw: unknown): string | null {
  if (typeof raw !== "string") return null; // bukan teks: tidak aman
  const text = raw.trim(); // buang spasi di tepi
  if (!text || text.length > 2000) return null; // kosong atau terlalu panjang: tidak aman
  try { // coba bentuk objek URL
    const url = new URL(text); // URL sah dibuat dari teks
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null; // hanya http atau https yang boleh dibuka
  } catch { // bentuk URL gagal
    return null; // tidak aman
  }
}

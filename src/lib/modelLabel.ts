/*
 * ===========================================================================
 * modelLabel.ts : nama model AI yang ramah dibaca pengguna
 * ===========================================================================
 *
 * PERAN FILE
 * Saat Applify menulis draf surat lamaran, server memberi tahu model AI mana yang dipakai dalam bentuk "slug"
 * mesin, misalnya `gemini:gemini-3.5-flash-lite`. File ini mengubah slug itu menjadi nama yang enak dibaca
 * ("Gemini 3.5 Flash-Lite"), dan menyediakan label cadangan bila model belum diketahui ("AI paket Free" atau
 * "AI paket Pro"). Aturan pentingnya: layar tidak boleh menampilkan slug mentah, dan tidak boleh mengarang nama model.
 * Isinya fungsi murni, diuji lewat tests/modelLabel.test.ts.
 *
 * POSISI DI ALUR APPLIFY
 *   1. Edge Function generate-application (supabase/functions) menjawab dengan `analysis.modelUsed`.
 *   2. src/services/aiApplicationService.ts menyimpannya apa adanya lewat rawModelUsed() (tanpa memformat).
 *   3. src/components/AIApplyModal.tsx memformatnya saat ditampilkan: formatModelUsed() untuk kalimat "Model yang
 *      menulis draf: ...", modelDisplay() untuk nama dengan cadangan label paket, aiPlanLabel() untuk label paket.
 *
 * ANALOGI LARAVEL/MYSQL
 * Seperti accessor Eloquent (getModelLabelAttribute) yang mengubah nilai mentah di kolom menjadi teks tampilan, dengan
 * KNOWN_MODELS berperan sebagai array konfigurasi (mirip config/models.php) berisi pola -> nama.
 *
 * DAFTAR ISI
 *   AiPlan            : tipe paket langganan ("free" atau "pro")
 *   KNOWN_MODELS      : daftar pola regex -> nama tampilan model yang dikenal
 *   OPENROUTER_ROUTER : pola untuk slug router OpenRouter (model asli belum diketahui)
 *   titleCase, prettifySlug : pembuat nama darurat untuk model yang tidak ada di daftar
 *   rawModelUsed      : membersihkan nilai mentah (trim, atau null)
 *   formatModelUsed   : slug -> nama ramah (atau null)
 *   aiPlanLabel       : label paket
 *   modelDisplay      : nama model bila ada, kalau tidak label paket
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kenapa tidak langsung menampilkan slug dari server?
 * J: Slug berisi nama penyedia, titik dua, dan kadang akhiran teknis (":free", tanggal versi). Pengguna tidak perlu
 *    melihatnya. Komentar asli file ini juga menegaskan layar tidak boleh menampilkan slug mentah.
 * T: Apa yang terjadi bila ada model baru yang belum ada di KNOWN_MODELS?
 * J: Jatuh ke nama darurat dari prettifySlug (mis. "foo-bar-5-5" menjadi "Foo Bar 5.5"). Daftar KNOWN_MODELS cukup
 *    ditambah satu baris bila ingin nama yang rapi.
 * T: Kenapa ada modelDisplay yang bisa mengembalikan label paket?
 * J: Sebelum draf dibuat (atau bila server tidak menyebut model) tidak ada model yang bisa dinamai. Menampilkan label
 *    paket lebih jujur daripada menebak nama model.
 */

/**
 * Nama model AI yang ditampilkan ke pengguna.
 *
 * Edge Function generate-application mengirim `analysis.modelUsed` dengan format `<penyedia>:<model>`
 * (misalnya `gemini:gemini-3.5-flash-lite`, `anthropic:claude-haiku-5-5`, `openrouter:google/gemma-4-31b-it:free`,
 * `numes:z-ai/glm-5.3-flash:free`).
 * Bila penyedia tidak menyebut nama model, isinya entri rantai apa adanya (misalnya `openrouter/free`).
 * Layar tidak boleh menampilkan slug mentah, dan sebelum ada draf layar tidak boleh mengklaim model tertentu.
 *
 * TypeScript murni tanpa impor, supaya jalan di bawah `node --test`.
 */

/**
 * Paket langganan pengguna. Union type: hanya boleh "free" atau "pro". Dipakai aiPlanLabel dan modelDisplay
 * untuk memilih label cadangan.
 */
export type AiPlan = "free" | "pro";

/*
 * KNOWN_MODELS : kamus pola -> nama tampilan.
 * Tipe `Array<[RegExp, string]>` = array berisi pasangan (tuple) [regex, string]. Regex ditulis di antara garis miring
 * (/.../), mirip pola preg_match di PHP.
 * Cara baca pola, dengan contoh:
 *   /gemini-3[.-]5-flash-lite/ : teks "gemini-3" + SATU karakter yang berupa titik atau tanda hubung ([.-] = salah satu
 *       dari dua karakter itu) + "5-flash-lite". Jadi cocok untuk "gemini-3.5-flash-lite" maupun "gemini-3-5-flash-lite".
 *   /qwen-?3[.-]8/ : tanda tanya setelah "-" berarti tanda hubung itu opsional, jadi cocok untuk "qwen3.8" dan "qwen-3.8".
 * Pola dites terhadap teks huruf kecil (lihat formatModelUsed), dicocokkan secara berurutan, dan yang PERTAMA cocok
 * dipakai. Pola tidak diberi jangkar ^ atau $, jadi cocok di bagian mana pun dari slug (mis. di belakang "google/").
 * Kalau diubah: menambah model baru = tambah satu baris pasangan [pola, nama]; menukar urutan hanya berpengaruh bila
 * dua pola sama-sama cocok pada satu slug.
 */
/** Pola nama model yang dikenal rantai draf (supabase/functions/_shared/providers.ts dan planInfo.PLAN_MODELS). */
const KNOWN_MODELS: Array<[RegExp, string]> = [
  [/gemini-3[.-]5-flash-lite/, "Gemini 3.5 Flash-Lite"], // Gemini 3.5 Flash-Lite (titik atau tanda hubung)
  [/gemini-4-hydrogen/, "Gemini 4 Hydrogen"], // Gemini 4 Hydrogen
  [/gemini-4-argon/, "Gemini 4 Argon"], // Gemini 4 Argon
  [/claude-haiku-5[.-]5/, "Claude Haiku 5.5"], // Claude Haiku 5.5
  [/claude-sonnet-5[.-]5/, "Claude Sonnet 5.5"], // Claude Sonnet 5.5
  [/glm-5[.-]3-flash/, "GLM 5.3 Flash"], // GLM 5.3 Flash
  [/deepseek-v4[.-]1-flash/, "DeepSeek V4.1 Flash"], // DeepSeek V4.1 Flash
  [/deepseek-v4-pro/, "DeepSeek V4 Pro"], // DeepSeek V4 Pro
  [/deepseek-v4-flash/, "DeepSeek V4 Flash"], // DeepSeek V4 Flash
  [/gemma-4-26b/, "Gemma 4 26B"], // Gemma 4 26B
  [/gemma-4-31b/, "Gemma 4 31B"], // Gemma 4 31B
  [/nemotron-3-super/, "NVIDIA Nemotron 3 Super"], // NVIDIA Nemotron 3 Super
  [/qwen-?3[.-]8/, "Qwen 3.8"], // Qwen 3.8
];

// OPENROUTER_ROUTER, cara baca polanya: ^ = awal teks; "openrouter" lalu "\/" (garis miring yang di-escape karena
// "/" juga pembatas regex); (free|auto) = salah satu dari dua kata itu; $ = akhir teks. Jadi hanya cocok untuk teks
// "openrouter/free" atau "openrouter/auto" persis. Artinya OpenRouter yang memilih modelnya sendiri, jadi nama
// model sebenarnya tidak diketahui dan layar cukup menulis "Model gratis OpenRouter".
/** Model yang dipilih router OpenRouter, jadi nama aslinya belum diketahui. */
const OPENROUTER_ROUTER = /^openrouter\/(free|auto)$/;

/*
 * titleCase : huruf pertama kata dijadikan kapital ("foo" -> "Foo"). `word[0]` = karakter pertama, `word.slice(1)` =
 * sisanya mulai indeks 1. Kata kosong dikembalikan apa adanya (penjagaan agar word[0] tidak undefined).
 * Tidak diekspor: pembantu prettifySlug.
 */
function titleCase(word: string): string {
  return word ? word[0].toUpperCase() + word.slice(1) : word; // huruf pertama kapital
}

/*
 * prettifySlug : nama darurat untuk model yang tidak cocok dengan KNOWN_MODELS.
 * Parameter: slug = nama model huruf kecil tanpa penyedia/vendor. Nilai kembali: string dengan kata dipisah spasi.
 * Langkah:
 *   1. split("-") memecah slug di tanda hubung; filter(Boolean) membuang potongan kosong (Boolean("") = false).
 *   2. Untuk tiap potongan t, lihat potongan terakhir yang sudah masuk (prev):
 *        - bila t satu digit (/^\d$/) DAN prev ada, seluruhnya angka (/^\d+$/), dan hanya satu digit: gabungkan jadi
 *          "prev.t" (dua angka berurutan dianggap versi desimal, mis. "5","5" -> "5.5");
 *        - selain itu masukkan sebagai potongan baru: bila diawali angka (/^\d/) jadikan huruf besar semua ("26b" ->
 *          "26B"), bila tidak, jadikan kata berhuruf awal kapital lewat titleCase.
 *   3. out.join(" ") menyatukan potongan dengan spasi.
 * Contoh: "foo-bar-5-5" -> "Foo Bar 5.5".
 * Kasus tepi: "gemma-4-26b" tidak digabung karena "26b" bukan satu digit; "v4-1" menjadi "V4 1" karena "v4" bukan
 *   angka murni (hanya digit tunggal setelah digit tunggal yang digabung).
 * Efek samping: tidak ada.
 * Kalau diubah: syarat `prev.length === 1` membatasi penggabungan hanya pada versi satu digit seperti "5.5".
 */
/** Nama darurat untuk model yang tidak ada di daftar: "foo-bar-5-5" menjadi "Foo Bar 5.5". */
function prettifySlug(slug: string): string {
  const tokens = slug.split("-").filter(Boolean); // pecah slug di tanda hubung
  const out: string[] = []; // wadah kata hasil
  for (const t of tokens) { // tiap kata
    const prev = out[out.length - 1]; // kata sebelumnya
    if (/^\d$/.test(t) && prev && /^\d+$/.test(prev) && prev.length === 1) out[out.length - 1] = `${prev}.${t}`; // dua angka satu digit berurutan digabung menjadi versi (misal 5 dan 3 menjadi 5.3)
    else out.push(/^\d/.test(t) ? t.toUpperCase() : titleCase(t)); // kata berawalan angka jadi huruf besar, selain itu huruf pertama kapital
  }
  return out.join(" "); // gabung dengan spasi
}

/*
 * rawModelUsed
 * Tujuan: membersihkan nilai `analysis.modelUsed` dari server tanpa mengubah isinya.
 * Parameter: raw = nilai apa pun (unknown). Nilai kembali: string yang sudah di-trim, atau null bila bukan string atau
 *   kosong/spasi saja. `raw.trim()` baru dipanggil sesudah `typeof raw === "string"` lolos (TypeScript menyempitkan tipe).
 * Dipakai aiApplicationService untuk menyimpan nilai asli; pemformatan ditunda sampai ditampilkan (formatModelUsed).
 * Efek samping: tidak ada.
 */
/** `modelUsed` apa adanya dari respons (teks tanpa spasi tepi), atau null. Diformat baru saat ditampilkan. */
export function rawModelUsed(raw: unknown): string | null {
  return typeof raw === "string" && raw.trim() ? raw.trim() : null; // teks tidak kosong tanpa spasi tepi, selain itu null
}

/*
 * formatModelUsed : fungsi utama file ini.
 * Parameter: raw = `analysis.modelUsed` apa adanya (unknown). Nilai kembali: nama ramah, atau null.
 * Langkah:
 *   1. rawModelUsed membersihkan nilai; kosong -> null.
 *   2. Ambil nama penyedia dari awalan "gemini:", "anthropic:", "openrouter:", atau "numes:" (flag `i` = tidak
 *      membedakan huruf besar/kecil; tanda kurung (...) menangkap nama penyedianya sebagai grup 1).
 *   3. Buang awalan itu (withoutProvider), jadikan huruf kecil (lower), dan catat apakah berakhir ":free".
 *   4. Slug router OpenRouter ("openrouter/free", "openrouter/auto") -> "Model gratis OpenRouter".
 *   5. Cocokkan dengan KNOWN_MODELS secara berurutan; yang cocok diberi akhiran lewat `tag`.
 *   6. Tak dikenal: ambil bagian setelah garis miring terakhir, buang ":free" dan tanggal versi 8 digit di ujung,
 *      lalu buat nama darurat dengan prettifySlug. Slug kosong -> null.
 * Kasus tepi: null berarti pemanggil harus jatuh ke label paket (lihat modelDisplay).
 * Efek samping: tidak ada.
 * Kalau diubah: menghapus awalan penyedia dari langkah 3 membuat pola KNOWN_MODELS tetap cocok (polanya tanpa jangkar),
 *   tetapi slug darurat di langkah 6 akan memuat nama penyedia di depannya.
 */
/**
 * Nama ramah untuk `modelUsed`. `null` bila tidak ada nilai yang bisa dipakai (kosong atau bukan teks),
 * supaya pemanggil jatuh ke label paket, bukan ke nama karangan.
 */
export function formatModelUsed(raw: unknown): string | null {
  const value = rawModelUsed(raw); // nama model mentah
  if (!value) return null; // kosong: tidak ada label

  // `.exec(value)` mengembalikan array hasil cocok (indeks 0 = seluruh cocokan, indeks 1 = grup pertama) atau null.
  // `?.[1]` = bila hasilnya null, seluruh ekspresi menjadi undefined tanpa galat. Maka `provider` bertipe string | undefined.
  const provider = /^(gemini|anthropic|openrouter|numes):/i.exec(value)?.[1].toLowerCase();
  const withoutProvider = value.replace(/^(gemini|anthropic|openrouter|numes):/i, ""); // buang awalan penyedia
  const lower = withoutProvider.toLowerCase(); // huruf kecil untuk dicocokkan
  // /:free$/ = teks berakhir dengan ":free" (akhiran penanda model gratis di OpenRouter).
  const isFree = /:free$/.test(lower);
  // Model Numes ditandai penyedianya; model gratis lain berasal dari OpenRouter.
  // `tag` = fungsi panah yang menambah keterangan di belakang nama: ternary bersarang
  // (jika numes: "(Numes)"; jika bukan tetapi gratis: "(gratis, OpenRouter)"; selain itu nama polos).
  const tag = (name: string) => (provider === "numes" ? `${name} (Numes)` : isFree ? `${name} (gratis, OpenRouter)` : name);

  if (OPENROUTER_ROUTER.test(lower)) return "Model gratis OpenRouter"; // router OpenRouter: label model gratis

  // Destructuring `[pattern, name]` memecah tiap pasangan KNOWN_MODELS. Loop berhenti di cocokan pertama (return).
  for (const [pattern, name] of KNOWN_MODELS) {
    if (pattern.test(lower)) return tag(name); // model dikenal: label dari kamus
  }

  // Slug tak dikenal: ambil nama setelah "vendor/", buang ":free" dan tanggal versi.
  // `.pop()!` = ambil elemen terakhir hasil split; tanda seru di akhir (non-null assertion) memberi tahu TypeScript
  // bahwa hasilnya pasti ada (split selalu menghasilkan minimal satu elemen). `-\d{8}$` = tanda hubung + tepat 8
  // digit di ujung teks, mis. "-20251001".
  const slug = lower.replace(/:free$/, "").split("/").pop()!.replace(/-\d{8}$/, "");
  if (!slug) return null; // slug kosong: tidak ada label
  const pretty = prettifySlug(slug); // bentuk slug yang dirapikan
  return tag(pretty); // label dengan keterangan penyedia
}

/*
 * aiPlanLabel : label paket untuk saat model belum diketahui. Parameter: tier ("pro" atau "free"). Nilai kembali:
 * "AI paket Pro" untuk pro, selain itu "AI paket Free". Sengaja tidak menyebut model tertentu. Tanpa efek samping.
 * Kalau diubah: teks ini tampil di AIApplyModal sebelum draf dibuat dan dalam kurung di "Model yang menulis draf".
 */
/** Label paket untuk saat model belum diketahui (sebelum draf dibuat): tidak menyebut model tertentu. */
export function aiPlanLabel(tier: AiPlan): string {
  return tier === "pro" ? "AI paket Pro" : "AI paket Free"; // Pro atau Free
}

/*
 * modelDisplay : nama untuk ditampilkan. Parameter: modelUsed (nilai mentah dari server), tier (paket).
 * `a ?? b` (nullish coalescing) = pakai a bila bukan null/undefined, kalau tidak pakai b. Di sini: nama model hasil
 * formatModelUsed, atau label paket bila model tidak diketahui. Beda dengan `||`: `??` hanya menggantikan null atau
 * undefined, bukan string kosong (tetapi formatModelUsed tidak pernah mengembalikan string kosong).
 * Kalau diubah: mengganti cadangan dengan nama model tebakan membuat layar mengklaim model yang tidak terbukti dipakai.
 */
/** Model yang benar-benar dipakai bila diketahui, kalau tidak label paket. */
export function modelDisplay(modelUsed: unknown, tier: AiPlan): string {
  return formatModelUsed(modelUsed) ?? aiPlanLabel(tier); // label model, atau label paket bila model tidak diketahui
}

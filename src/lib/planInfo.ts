/**
 * ============================================================================================================
 * planInfo.ts  (src/lib/planInfo.ts)
 * ============================================================================================================
 *
 * PERAN FILE
 * "Daftar isi paket" Free dan Pro dalam satu tempat: daftar fitur yang dijanjikan tiap paket, fitur yang masih rencana,
 * dan urutan model AI yang dicoba untuk tiap paket. Datanya konstanta (tidak ada logika), supaya halaman beranda,
 * halaman langganan, dan tab pengaturan AI menampilkan isi yang sama dan tidak saling bertentangan.
 *
 * POSISI DI ALUR APPLIFY
 * Hanya tampilan. Pembaca:
 *  - src/routes/index.tsx            : kartu harga di halaman beranda (FREE_FEATURES, PRO_FEATURES, PLANNED_FEATURES),
 *  - src/routes/subscription.tsx     : halaman langganan (daftar fitur yang sama),
 *  - src/routes/automation-settings.tsx : tab pengaturan AI, `PLAN_MODELS[tier]` menampilkan model yang dipakai paket pengguna.
 * Isi daftar harus cocok dengan perilaku kode sungguhan di tiga tempat (lihat komentar lama di bawah): Edge Function
 * generate-application (draf surat), worker/src/lib/ai.ts (agen pengisi formulir), dan backend/services/ai-pipeline.service.ts.
 * Tes penjaga: tests/planInfo.test.ts dan tests/proMonthlyQuota.test.ts (angka kuota).
 *
 * ANALOGI LARAVEL/MYSQL
 * Setara file config/plans.php (array konfigurasi paket) yang dibaca oleh view Blade. Tidak ada tabel MySQL; angka kuota
 * diambil dari file bersama quota.ts, yang nilainya juga ditanam di basis data lewat trigger.
 *
 * DAFTAR ISI
 * - GOLDEN_WINDOW_LABEL : teks fitur "Golden Window Sniper (segera hadir)", fitur yang belum dibangun.
 * - FREE_FEATURES       : daftar fitur paket Free.
 * - PRO_FEATURES        : daftar fitur paket Pro.
 * - PLANNED_FEATURES    : fitur rencana, ditampilkan terpisah dari isi paket.
 * - PlanModel           : bentuk satu baris model AI (nama, peran, penjelasan).
 * - PLAN_MODELS         : urutan model per paket plus catatan.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kenapa Golden Window Sniper dipisah ke PLANNED_FEATURES dan bertuliskan "segera hadir"?
 * J: Fitur itu belum ada di kode (tidak ada deteksi umur lowongan, peringatan, atau lamar otomatis dini). Aturan proyek:
 *    fitur yang belum ada tidak boleh ditampilkan seolah sudah berjalan.
 * T: Dari mana angka 10 dan 100 draf per bulan?
 * J: Dari FREE_MONTHLY_QUOTA dan PRO_MONTHLY_QUOTA di supabase/functions/_shared/quota.ts (diteruskan lewat quotaStatus.ts).
 *    Nilai yang benar-benar menegakkan batas adalah kolom subscriptions.monthly_quota di basis data; konstanta ini hanya untuk teks tampilan.
 * T: Bagaimana memastikan daftar model tidak berbohong?
 * J: tests/planInfo.test.ts membandingkan nama model di sini dengan nama model di kode Edge Function, worker, dan backend.
 */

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
// Dua angka kuota bulanan (Free dan Pro). Diimpor dari quotaStatus.ts (yang meneruskannya dari
// supabase/functions/_shared/quota.ts), sehingga teks fitur di bawah otomatis ikut berubah bila angka kuota diubah di satu tempat.
// Akhiran ".ts" ditulis eksplisit agar file ini bisa dijalankan langsung oleh `node --test`.
import { FREE_MONTHLY_QUOTA, PRO_MONTHLY_QUOTA } from "./quotaStatus.ts";

/** Golden Window Sniper is not built: there is no job-age detection, alert or early auto-apply in the code. */
export const GOLDEN_WINDOW_LABEL = "Golden Window Sniper (segera hadir)";

/**
 * FREE_FEATURES: butir fitur paket Free yang ditampilkan di kartu harga (array teks).
 *
 * Tanda `${...}` di dalam teks berlatar tanda petik terbalik (template literal) menyisipkan nilai konstanta, jadi butir
 * pertama berbunyi "10 draf AI per bulan (kuota bulanan)". Butir lain teks biasa.
 * Kalau diubah: teks ini hanya tampilan, tidak mengubah batas sebenarnya. Mengubah "10 lamaran terkirim per hari" tanpa
 * mengubah worker/src/lib/quota.ts dan backend/services/rate-limit.service.ts membuat halaman berbohong. Tes planInfo
 * dan proMonthlyQuota akan mengingatkan.
 */
export const FREE_FEATURES = [
  `${FREE_MONTHLY_QUOTA} draf AI per bulan (kuota bulanan)`, // butir paket gratis: kuota draf bulanan
  "Hingga 10 lamaran terkirim per hari (batas harian, direset pukul 07.00 WIB)", // butir: batas lamaran harian
  "AI Basic (draf surat memakai model gratis Numes, Gemini, dan OpenRouter; Claude hanya cadangan terakhir)", // butir: model AI untuk draf
  "Surat lamaran standar", // butir: surat standar
  "Skill radar dasar (untuk bidang teknologi)", // butir: skill radar dasar
  "Green Career Track (terbuka untuk semua paket)", // butir: Green Career Track
  "Human approval", // butir: persetujuan manusia
];

/**
 * PRO_FEATURES: butir fitur paket Pro di kartu harga. Hanya memuat apa yang BERBEDA dari Free (kuota draf, batas kirim
 * harian, model AI). Kalau diubah: sama seperti FREE_FEATURES, hanya tampilan; batas sebenarnya ada di kode server.
 */
export const PRO_FEATURES = [
  `${PRO_MONTHLY_QUOTA} draf AI per bulan (kuota bulanan)`, // butir paket Pro: kuota draf bulanan
  "Hingga 20 lamaran terkirim per hari (batas harian, direset pukul 07.00 WIB)", // butir: batas lamaran harian
  "AI Premium (draf surat memakai Claude Sonnet 5.5 lebih dulu; Numes dan Gemini 4 menjadi cadangan)", // butir: model AI premium
];

// PLANNED_FEATURES: tipe `string[]` ditulis eksplisit supaya pemanggil menerima daftar teks biasa (bukan tuple literal).
// Kalau diubah: memindahkan GOLDEN_WINDOW_LABEL ke PRO_FEATURES berarti mengklaim fitur yang belum ada (melanggar aturan kejujuran).
/** Rencana fitur yang belum ada di kode. Ditampilkan terpisah dari daftar paket berbayar, bukan sebagai isi paket. */
export const PLANNED_FEATURES: string[] = [GOLDEN_WINDOW_LABEL];

/**
 * PlanModel: bentuk satu baris model AI pada tampilan pengaturan.
 * - name : nama yang ditampilkan.
 * - role : "Utama" (dicoba pertama) atau "Cadangan" (dicoba bila sebelumnya gagal); tipe union dua teks persis.
 * - desc : penjelasan satu kalimat.
 */
export interface PlanModel {
  name: string; // nama model
  /** Position in the order the system tries them. */
  role: "Utama" | "Cadangan";
  desc: string; // penjelasan peran model
}

/**
 * PLAN_MODELS: urutan model AI yang dicoba untuk tiap paket, plus catatan penjelas.
 *
 * Tipe `Record<"free" | "pro", {...}>` berarti objek ini WAJIB punya tepat dua kunci, "free" dan "pro", dan masing-masing
 * berisi `{ models: PlanModel[]; note: string }`. Bila salah satu kunci terlupa, TypeScript menolak saat dikompilasi.
 * Urutan di dalam array `models` adalah urutan percobaan: yang pertama dicoba lebih dulu, bila gagal lanjut ke berikutnya
 * (pola fallback atau rantai cadangan).
 * Dibaca di automation-settings.tsx: `PLAN_MODELS[tier]` memilih daftar berdasarkan paket pengguna.
 * Kalau diubah: nama dan urutan di sini hanya penjelasan untuk pengguna. Urutan yang dijalankan sebenarnya ada di
 * supabase/functions/generate-application/index.ts (FREE_MODELS dan PRO_MODELS), worker/src/lib/ai.ts, dan
 * backend/services/ai-pipeline.service.ts. Tes tests/planInfo.test.ts menjaga agar keduanya tetap sinkron.
 */
export const PLAN_MODELS: Record<"free" | "pro", { models: PlanModel[]; note: string }> = {
  free: { // paket gratis
    models: [ // daftar model sesuai urutan percobaan
      { name: "GLM 5.3 Flash (Numes)", role: "Utama", desc: "Model gratis dari Numes, dicoba lebih dulu untuk draf surat lamaran" }, // utama: GLM 5.3 Flash (Numes)
      { name: "DeepSeek V4.1 Flash (Numes)", role: "Cadangan", desc: "Model gratis dari Numes, dicoba untuk draf bila GLM 5.3 Flash tidak menjawab" }, // cadangan: DeepSeek V4.1 Flash (Numes)
      { name: "Gemini 3.5 Flash-Lite", role: "Cadangan", desc: "Cadangan draf bila model Numes tidak tersedia (Google AI Studio)" }, // cadangan: Gemini 3.5 Flash-Lite
      { name: "Gemma 4 (26B, lalu 31B)", role: "Cadangan", desc: "Model gratis OpenRouter, dicoba sesudah Numes dan Gemini untuk draf, agen pengisi formulir, dan backend" }, // cadangan: Gemma 4 (26B, lalu 31B)
      { name: "NVIDIA Nemotron 3 Super", role: "Cadangan", desc: "Model gratis OpenRouter" }, // cadangan: NVIDIA Nemotron 3 Super
      { name: "Qwen 3.8", role: "Cadangan", desc: "Model gratis OpenRouter untuk agen pengisi formulir dan backend" }, // cadangan: Qwen 3.8
      { name: "Groq (gpt-oss, Qwen)", role: "Cadangan", desc: "Penyedia terpisah, dipakai bila model gratis OpenRouter tidak menjawab" }, // cadangan: Groq (gpt-oss, Qwen)
      { name: "Claude Haiku 5.5", role: "Cadangan", desc: "Cadangan terakhir (Anthropic), dipakai hanya bila semua model di atas tidak menjawab" }, // cadangan: Claude Haiku 5.5
    ],
    note: "Model yang sedang tidak tersedia dilewati otomatis, lalu sistem beralih ke model berikutnya.", // catatan: model yang tidak tersedia dilewati otomatis
  },
  pro: { // paket Pro
    models: [ // daftar model sesuai urutan percobaan
      { name: "Claude Sonnet 5.5", role: "Utama", desc: "Model Anthropic, dicoba lebih dulu untuk draf surat lamaran" }, // utama: Claude Sonnet 5.5
      { name: "Claude Haiku 5.5", role: "Cadangan", desc: "Model Anthropic, dicoba untuk draf bila Claude Sonnet 5.5 tidak menjawab" }, // cadangan: Claude Haiku 5.5
      { name: "GLM 5.3 Flash (Numes)", role: "Cadangan", desc: "Model dari Numes, dicoba bila kedua model Claude tidak menjawab" }, // cadangan: GLM 5.3 Flash (Numes)
      { name: "DeepSeek V4.1 Flash (Numes)", role: "Cadangan", desc: "Model dari Numes, dicoba untuk draf bila GLM 5.3 Flash tidak menjawab" }, // cadangan: DeepSeek V4.1 Flash (Numes)
      { name: "Gemini 4 Hydrogen", role: "Cadangan", desc: "Model Google AI Studio, dicoba bila model Numes tidak menjawab" }, // cadangan: Gemini 4 Hydrogen
      { name: "Gemini 4 Argon", role: "Cadangan", desc: "Cadangan terakhir untuk draf bila Gemini 4 Hydrogen tidak menjawab" }, // cadangan: Gemini 4 Argon
    ],
    note: "Model dipilih menurut paketmu; bila satu model sedang tidak tersedia, sistem beralih ke model cadangan. Fitur regenerate surat di layar persetujuan saat ini memakai rangkaian model gratis untuk semua paket.", // catatan: model dipilih menurut paket
  },
};

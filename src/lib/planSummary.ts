/**
 * planSummary.ts: menyusun teks ringkasan paket langganan (Gratis/Pro/Kampus) untuk kartu "Paket Saya".
 *
 * PERAN
 * Selama masa uji coba, pembayaran dimatikan (`VITE_ENABLE_BILLING` bukan "true"), jadi kartu tagihan lengkap
 * disembunyikan. Sebagai gantinya halaman Pengaturan menampilkan kartu hanya-baca berisi nama paket, jatah draf AI
 * per bulan, dan catatan bahwa pembayaran belum dibuka. File ini hanya menyusun TEKS-nya (tanpa tombol bayar/upgrade).
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh `src/routes/settings.tsx`: `describePlanSummary(plan.tier, plan.quota?.quota)` lalu
 * `planSummary.sentence` dan `planSummary.note` ditampilkan saat `!billing`. `plan` berasal dari hook langganan
 * (`src/hooks/useSubscription.ts`); angka kuota dari RPC database `get_quota_status`. File ini memanggil
 * `monthlyQuotaForTier` (`src/lib/quotaStatus.ts`, yang menerusnya dari `supabase/functions/_shared/quota.ts`)
 * hanya sebagai angka cadangan. Tes: `tests/planSummary.test.ts`.
 *
 * ANALOGI LARAVEL
 * Mirip method presenter/accessor yang mengubah model `Subscription` menjadi kalimat siap tampil di Blade.
 * Kuota yang dibaca dari database mirip kolom `monthly_quota` pada tabel `subscriptions`; angka bawaan paket mirip
 * nilai `config('plans.free.quota')` yang dipakai bila kolom itu kosong.
 *
 * DAFTAR ISI
 * - `PlanSummaryTier`      : tipe paket yang dikenal ("free" | "pro" | "kampus").
 * - `TIER_LABEL`           : peta kode paket -> nama tampilan.
 * - `PlanSummary`          : bentuk hasil (heading, allowance, sentence, note).
 * - `PLAN_READONLY_NOTE`   : catatan tetap "pembayaran belum dibuka".
 * - `describePlanSummary`  : fungsi utama.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa angka dari database dipakai apa adanya, bukan angka tetap per paket?"
 *    Kolom `subscriptions.monthly_quota` bisa diatur per akun (mis. akun peneliti). Menampilkan angka tetap akan
 *    bohong untuk akun yang batasnya diubah. Angka bawaan hanya dipakai bila angka dari database belum terbaca.
 * 2. "Kenapa paket Kampus tidak menyebut angka?"
 *    Angka bawaan hanya didefinisikan untuk Free dan Pro. Untuk paket lain, tanpa angka dari database kalimatnya
 *    cukup "Paket Kampus." supaya tidak mengarang jatah.
 * 3. "Apakah file ini membaca database?"
 *    Tidak. Murni fungsi teks; data dibaca di tempat lain dan diberikan sebagai parameter.
 */

/**
 * Ringkasan paket untuk Pengaturan saat pembayaran dimatikan (VITE_ENABLE_BILLING bukan "true").
 *
 * Kartu "Paket & Tagihan" memang disembunyikan selama uji coba karena tombolnya mengarah ke pembayaran. Tanpa
 * kartu apa pun, responden tidak tahu paket dan batas draf miliknya (uji E2E production 26 November 2026: tidak ada
 * kartu paket di Pengaturan). Ringkasan ini hanya membaca: paket, jumlah draf AI per bulan, dan catatan bahwa
 * pembayaran belum dibuka. Tidak ada tombol bayar atau upgrade.
 *
 * Murni (tanpa React atau Supabase) supaya bisa dites dengan `node --test`.
 */

// monthlyQuotaForTier(tier) = jatah draf bulanan bawaan sebuah paket (Free 10, Pro 100). Dipakai di sini hanya
// sebagai angka cadangan bila jumlah dari database belum diketahui.
import { monthlyQuotaForTier } from "./quotaStatus.ts";

// Union tipe literal: variabel bertipe ini hanya boleh berisi tiga teks itu (kompilator menolak "premium", dsb.).
export type PlanSummaryTier = "free" | "pro" | "kampus";

// `Record<PlanSummaryTier, string>` = objek yang WAJIB punya ketiga kunci paket, masing-masing bernilai teks.
// Kalau suatu hari ditambah paket baru di `PlanSummaryTier`, TypeScript memaksa peta ini ikut dilengkapi.
const TIER_LABEL: Record<PlanSummaryTier, string> = { free: "Gratis", pro: "Pro", kampus: "Kampus" };

/**
 * Hasil `describePlanSummary`. Empat bagian dipisah supaya tampilan bebas memilih: `sentence` dipakai di Pengaturan,
 * sementara `heading`/`allowance` tersedia bila suatu saat ingin ditata terpisah.
 */
export interface PlanSummary {
  /** Contoh: "Paket Gratis". */
  heading: string;
  /** Contoh: "10 draf AI per bulan". Kosong bila jumlahnya belum diketahui. */
  allowance: string;
  /** Satu kalimat lengkap untuk layar: "Paket Gratis, 10 draf AI per bulan." */
  sentence: string;
  note: string; // catatan tambahan
}

// Catatan tetap di bawah kalimat paket. Menunjuk ke kartu "Kuota Draf AI" untuk sisa kuota (bukan angka di sini).
export const PLAN_READONLY_NOTE =
  "Pembayaran belum dibuka selama masa uji coba, jadi tidak ada tagihan atau tombol upgrade. Sisa kuota bulan ini ada di kartu Kuota Draf AI."; // isi catatan: pembayaran belum dibuka selama masa uji coba

/**
 * @param quotaPerMonth batas draf bulanan dari database (`get_quota_status`), bila sudah terbaca. Angka dari database
 *   dipakai apa adanya, karena `subscriptions.monthly_quota` bisa diatur per akun (mis. akun peneliti).
 *   Tanpa angka itu, paket Free dan Pro memakai angka bawaannya; paket lain tidak menyebut angka.
 */
/*
 * Rincian describePlanSummary (penjelasan parameter ringkasnya ada di blok JSDoc di atas).
 * Tujuan: menghasilkan teks "Paket Gratis, 10 draf AI per bulan." dari kode paket dan jatah bulanan.
 * Nilai kembali: objek `PlanSummary` (heading, allowance, sentence, note).
 * Langkah kerja:
 * 1. Cari nama tampilan paket; bila kode tidak dikenal (data rusak), jatuh ke label paket Gratis.
 * 2. Validasi angka kuota: harus bertipe number, berhingga (bukan NaN/Infinity), dan tidak negatif; lalu dibulatkan
 *    ke bawah dengan `Math.floor`. Bila tidak lolos, `known` = null.
 * 3. Tentukan jumlah: pakai `known` bila ada; bila tidak, untuk paket free/pro pakai angka bawaan paket; untuk
 *    paket lain (kampus) tidak ada angka (null).
 * 4. Susun kalimat. Tanpa angka, kalimatnya hanya "Paket X." tanpa jatah.
 * Kasus tepi: kuota 0 dari database TETAP dipakai (0 >= 0) dan tampil "0 draf AI per bulan"; kuota -5 atau NaN
 * diabaikan lalu dipakai angka bawaan.
 * Efek samping: tidak ada.
 * Kalau diubah: mengganti `?? ` dengan `||` membuat kuota 0 dari database dianggap tidak ada lalu diganti angka
 * bawaan (menampilkan jatah yang tidak sesuai). Menghapus `Math.floor` bisa menampilkan angka pecahan.
 */
export function describePlanSummary(tier: PlanSummaryTier, quotaPerMonth: number | null | undefined): PlanSummary {
  // `TIER_LABEL[tier] ?? TIER_LABEL.free`: `??` hanya jatuh ke kanan bila kiri undefined/null (kode paket asing).
  const label = TIER_LABEL[tier] ?? TIER_LABEL.free;
  // Tiga syarat angka valid (type guard `typeof` + `Number.isFinite` + tidak negatif), lalu dibulatkan ke bawah.
  const known = typeof quotaPerMonth === "number" && Number.isFinite(quotaPerMonth) && quotaPerMonth >= 0 ? Math.floor(quotaPerMonth) : null;
  // Angka dari database diutamakan; cadangan hanya untuk free/pro; paket lain tetap null (tidak mengarang angka).
  const count = known ?? (tier === "free" || tier === "pro" ? monthlyQuotaForTier(tier) : null);
  const allowance = count === null ? "" : `${count} draf AI per bulan`; // teks jatah draf AI per bulan, kosong bila tidak ada angka
  const heading = `Paket ${label}`; // judul paket
  return { // hasil ringkasan
    heading, // judul
    allowance, // jatah
    sentence: allowance ? `${heading}, ${allowance}.` : `${heading}.`, // kalimat gabungan judul dan jatah
    note: PLAN_READONLY_NOTE, // catatan paket
  };
}

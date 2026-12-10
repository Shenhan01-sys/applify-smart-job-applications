/**
 * ============================================================================================================
 * quotaStatus.ts  (src/lib/quotaStatus.ts)
 * ============================================================================================================
 *
 * PERAN FILE
 * Pintu masuk frontend untuk urusan "kuota draf AI bulanan". Logika dasarnya (membaca hasil fungsi basis data
 * get_quota_status / consume_monthly_apply menjadi objek rapi) ada di supabase/functions/_shared/quota.ts karena
 * dipakai bersama oleh Edge Function generate-application (Deno), aplikasi React, dan tes node. File ini melakukan dua hal:
 *  (1) meneruskan ulang (re-export) isi quota.ts supaya komponen frontend cukup mengimpor dari "@/lib/quotaStatus", dan
 *  (2) menambah satu fungsi khusus frontend, quotaFromEdgeResponse(), untuk membaca kuota yang dikirim balik oleh
 *      Edge Function generate-application.
 *
 * POSISI DI ALUR APPLIFY
 * Kuota dipakai saat pengguna menekan "Lamar dengan AI": setiap draf baru memotong 1 kuota bulanan (Free 10, Pro 100,
 * lihat quota.ts). Pemanggil file ini:
 *  - src/components/AIApplyModal.tsx   : parseQuotaStatus(hasil RPC get_quota_status) untuk teks "sisa kuota",
 *  - src/hooks/useSubscription.ts      : parseQuotaStatus untuk lencana kuota,
 *  - src/routes/dashboard.tsx          : parseQuotaStatus untuk kartu kuota di Beranda,
 *  - src/services/aiApplicationService.ts : quotaFromEdgeResponse(res.quota) sesudah draf dibuat,
 *  - src/lib/planInfo.ts dan src/lib/planSummary.ts : konstanta kuota per paket dan monthlyQuotaForTier.
 * Tes: tests/quotaStatus.test.ts dan tests/proMonthlyQuota.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Mirip memanggil stored procedure MySQL (`CALL get_quota_status(user_id)`) lalu memetakan barisnya ke sebuah DTO/Resource.
 * File quota.ts setara "mapper" bersama; file ini setara adapter tipis di sisi view. Re-export mirip `class_alias` atau
 * facade: nama lain untuk benda yang sama.
 *
 * DAFTAR ISI
 * - (re-export) parseQuotaStatus, DEFAULT_MONTHLY_QUOTA, FREE_MONTHLY_QUOTA, PRO_MONTHLY_QUOTA, monthlyQuotaForTier,
 *   tipe QuotaSummary, semuanya didefinisikan di supabase/functions/_shared/quota.ts.
 * - whole(v)                     : pembantu pribadi, ubah nilai menjadi bilangan bulat tak negatif atau undefined.
 * - quotaFromEdgeResponse(raw)   : baca field `quota` dari respons Edge Function menjadi QuotaSummary atau null.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kenapa tidak cukup memakai parseQuotaStatus untuk respons Edge Function juga?
 * J: Edge Function mengirim kuota yang SUDAH diparse (kunci quota, used, remaining, allowed). parseQuotaStatus mencari
 *    kunci `limit_qty` atau `limit`; kalau tidak ketemu ia jatuh ke bawaan 10, padahal paket Pro punya batas 100. Karena itu
 *    dibuat fungsi terpisah.
 * T: Kenapa mengembalikan null, bukan bawaan 10, bila data tidak terbaca?
 * J: Supaya layar menampilkan "tidak diketahui" daripada angka karangan 10 / 10 yang bisa menyesatkan pengguna.
 * T: Mengapa file di folder supabase/ diimpor dari src/?
 * J: Satu sumber kebenaran. Kalau ada dua salinan parser, perubahan di satu sisi bisa membuat tampilan dan server berbeda
 *    pendapat tentang sisa kuota.
 */

// Impor lokal untuk dipakai di dalam file ini (parseQuotaStatus dipanggil oleh quotaFromEdgeResponse di bawah). Path relatif
// "../../supabase/functions/_shared/quota.ts" keluar dari src/lib lalu masuk ke folder Edge Function. Akhiran ".ts" ditulis
// eksplisit agar file ini bisa dijalankan langsung oleh `node --test` (Node tidak menebak ekstensi). `type QuotaSummary`
// menandai impor tipe saja: hilang saat dikompilasi.
import { parseQuotaStatus, type QuotaSummary } from "../../supabase/functions/_shared/quota.ts";

// The shared parser also runs inside the generate-application Edge Function, so it lives next to it.
// Re-export: `export { ... } from "..."` meneruskan nama-nama ini ke pengimpor file ini tanpa menyalin kodenya. Impor di atas
// hanya untuk pemakaian internal, jadi nama yang sama harus ditulis lagi di sini agar ikut terekspor.
export {
  parseQuotaStatus, // fungsi: mengurai hasil RPC get_quota_status
  DEFAULT_MONTHLY_QUOTA, // kuota bawaan bulanan
  FREE_MONTHLY_QUOTA, // kuota bulanan paket gratis
  PRO_MONTHLY_QUOTA, // kuota bulanan paket Pro
  monthlyQuotaForTier, // fungsi: kuota bulanan menurut paket
  type QuotaSummary, // tipe ringkasan kuota
} from "../../supabase/functions/_shared/quota.ts"; // asal: berkas bersama di supabase/functions/_shared/quota.ts

/**
 * whole: mengubah nilai apa pun menjadi bilangan bulat tak negatif, atau undefined bila tidak bisa.
 * (Salinan pembantu `count` di quota.ts; sengaja pribadi di file ini karena `count` di sana tidak diekspor.)
 *
 * Parameter: v bertipe `unknown` = tipe paling aman di TypeScript, "bisa apa saja, periksa dulu sebelum dipakai".
 * Nilai kembali: number (bulat >= 0) atau undefined.
 *
 * Langkah kerja
 * 1. Bila v teks tidak kosong, ubah ke angka dengan Number(); selain itu biarkan apa adanya. (Teks kosong tidak
 *    diubah, karena Number("") akan menjadi 0 dan itu menyesatkan.)
 * 2. Terima hanya bila hasilnya bertipe number, terbatas (bukan NaN atau Infinity), dan >= 0.
 * 3. Bulatkan ke bawah dengan Math.floor (3.9 menjadi 3).
 *
 * Kasus tepi: null, boolean, objek, NaN, angka negatif, dan teks bukan angka menghasilkan undefined.
 * Efek samping: tidak ada.
 * Kalau diubah: bila syarat `n >= 0` dihapus, kuota negatif ikut lolos dan sisa kuota bisa tampil minus.
 */
const whole = (v: unknown): number | undefined => {
  // Teks tidak kosong diubah ke angka; selain itu nilai apa adanya.
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  // Hanya angka terhingga dan tidak negatif, dibulatkan ke bawah; selain itu undefined.
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined;
};

/**
 * quotaFromEdgeResponse: menerjemahkan field `quota` dari balasan Edge Function generate-application menjadi QuotaSummary.
 *
 * Parameter: raw (unknown) = nilai `res.quota` dari balasan; bisa objek, array satu baris (bentuk mentah RPC), atau sampah.
 * Nilai kembali: QuotaSummary ({ quota, used, remaining, allowed }) atau null bila datanya tidak bisa dipakai.
 *
 * Langkah kerja
 * 1. Bila raw array, ambil elemen pertama (hasil RPC `returns table` datang sebagai array satu baris); selain itu pakai raw.
 * 2. Bukan objek atau kosong -> null.
 * 3. Bila ada kunci `limit_qty` atau `limit`, berarti ini baris mentah RPC: serahkan ke parseQuotaStatus.
 * 4. Bila tidak, baca bentuk yang sudah diparse server: quota dan remaining wajib ada (lolos fungsi whole); kalau salah
 *    satunya tidak ada -> null.
 * 5. Susun hasil. `used` memakai nilai server, atau dihitung quota - remaining (minimal 0) bila tidak ada. `allowed`
 *    memakai nilai boolean server, atau dianggap true selama remaining > 0.
 *
 * Kasus tepi: tidak melempar galat untuk masukan aneh; selalu mengembalikan null. Efek samping: tidak ada.
 * Kalau diubah: bila cabang `limit_qty` dihapus, baris mentah RPC ditolak (null) karena tidak punya kunci `quota`.
 * Bila `return null` diganti nilai bawaan 10, layar akan menampilkan kuota karangan untuk paket Pro.
 */
/**
 * The `quota` field of a generate-application response. The function sends it already parsed
 * ({ quota, used, remaining, allowed }), which parseQuotaStatus would misread: it looks for `limit_qty` and falls
 * back to the default of 10, wrong for a plan with another limit. A raw RPC row still goes through parseQuotaStatus.
 * Returns null when there is nothing usable, so the screen shows "unknown" instead of an invented 10 / 10.
 */
export function quotaFromEdgeResponse(raw: unknown): QuotaSummary | null {
  // `any` mematikan pemeriksaan tipe untuk variabel ini, dipakai karena bentuk balasan tidak dijamin. Operator `in` memeriksa
  // apakah sebuah kunci ada di objek, tanpa peduli nilainya.
  const row: any = Array.isArray(raw) ? raw[0] : raw;
  // Bukan objek: null.
  if (!row || typeof row !== "object") return null;
  // Baris mentah RPC (punya limit_qty atau limit): format dasarnya sama dengan yang dikenal parseQuotaStatus.
  if ("limit_qty" in row || "limit" in row) return parseQuotaStatus(row);
  // Bentuk yang sudah diparse Edge Function: { quota, used, remaining, allowed }. quota dan remaining wajib valid.
  const quota = whole(row.quota);
  // Sisa kuota.
  const remaining = whole(row.remaining);
  // Kuota atau sisa tidak ada: null.
  if (quota === undefined || remaining === undefined) return null;
  // Susun ringkasan.
  return {
    quota, // kuota bulanan
    // `??` (nullish coalescing): pakai nilai kiri kecuali undefined/null, lalu jatuh ke nilai kanan.
    // Math.max(0, ...) mencegah angka minus bila server mengirim remaining lebih besar dari quota.
    used: whole(row.used) ?? Math.max(0, quota - remaining),
    remaining, // sisa kuota
    allowed: typeof row.allowed === "boolean" ? row.allowed : remaining > 0, // boleh membuat draf: dari respons, atau sisa lebih dari 0
  };
}

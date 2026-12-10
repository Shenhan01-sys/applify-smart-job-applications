/**
 * supabase/functions/_shared/quota.ts : membaca dan menafsirkan KUOTA draf AI bulanan pengguna.
 *
 * PERAN FILE
 * Basis data punya dua fungsi Postgres (RPC), `get_quota_status` (membaca sisa kuota) dan `consume_monthly_apply`
 * (memotong kuota). Keduanya dideklarasikan `returns table (...)`, sehingga PostgREST (lapisan HTTP Supabase)
 * mengirim ARRAY berisi satu baris, bukan objek. File ini mengubah bentuk mentah itu (array, satu objek, atau
 * kosong) menjadi satu objek rapi `{ quota, used, remaining, allowed }`. Bug lama: membaca `data.remaining`
 * langsung dari array menghasilkan `undefined` dan diam-diam mematikan pengecekan kuota.
 *
 * KONTEKS: EDGE FUNCTION DAN DENO
 * Edge Function = fungsi server kecil milik Supabase yang berjalan di runtime Deno. File ini TypeScript murni
 * (tanpa API Deno, tanpa API browser), maka satu file yang sama dipakai oleh tiga pihak: Edge Function,
 * aplikasi React, dan tes `node --test`.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh:
 *   - supabase/functions/generate-application/index.ts (memeriksa dan memotong kuota sebelum memanggil model);
 *   - src/lib/quotaStatus.ts, yang mengimpor file ini lewat path relatif lalu meneruskannya (re-export) ke
 *     src/components/AIApplyModal.tsx, src/hooks/useSubscription.ts, src/routes/dashboard.tsx, src/lib/planInfo.ts.
 * Salinan logikanya di sisi backend Fastify: backend/services/quota-status.ts (bukan byte-identik; tes backend
 * `pro-monthly-quota.test.ts` memeriksa konstanta 10 dan 100 di file ini).
 * Analogi Laravel: seperti helper yang membungkus hasil `DB::select('select * from get_quota_status(?)')`
 * (yang selalu berupa koleksi baris) menjadi satu objek DTO.
 *
 * DAFTAR ISI
 *   - DEFAULT_MONTHLY_QUOTA, FREE_MONTHLY_QUOTA, PRO_MONTHLY_QUOTA : angka kuota bawaan (10 dan 100).
 *   - monthlyQuotaForTier : kuota bawaan sebuah paket (hanya "pro" yang 100).
 *   - QuotaSummary : bentuk hasil yang sudah rapi.
 *   - count (privat) : mengubah nilai mentah menjadi bilangan bulat tidak negatif, atau undefined.
 *   - parseQuotaStatus : fungsi utama, menormalkan hasil RPC.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Apakah konstanta 10 dan 100 ini yang menegakkan batas kuota?
 *   J: Tidak. Yang menegakkan batas adalah kolom `subscriptions.monthly_quota` di database (diisi trigger).
 *      Konstanta di sini untuk teks harga dan nilai cadangan tampilan saja (lihat komentar lama di bawah).
 *   T: Kenapa hasil RPC dibaca dengan `Array.isArray(raw) ? raw[0] : raw`?
 *   J: Fungsi `returns table` dikirim PostgREST sebagai array berisi satu baris. Bila suatu saat berupa objek
 *      tunggal, kode tetap jalan. Tanpa baris ini `remaining` menjadi undefined dan kuota tidak pernah habis.
 *   T: Apa yang terjadi untuk akun baru yang belum punya baris langganan?
 *   J: Hasil RPC kosong, `row` falsy, dan fungsi mengembalikan kuota bawaan 10 dengan `allowed: true`.
 */
// Monthly AI-draft quota: how to read what the database functions get_quota_status / consume_monthly_apply
// return. Pure TypeScript, no Deno or browser APIs, so the Edge Function, the React app and node:test share
// this one file (database/rpc.sql is the source of truth for the columns).
//
// Both functions are declared `returns table (...)`, so PostgREST sends an ARRAY with one row
// ({ allowed, used, limit_qty, remaining[, period] }), not an object. Reading `data.remaining` straight
// off the array gives undefined, which silently disabled the quota check.

/**
 * DEFAULT_MONTHLY_QUOTA : kuota cadangan (10 draf per bulan) bila hasil RPC kosong atau tidak memuat batas.
 * Kalau diubah: akun tanpa baris langganan dan hasil RPC tanpa `limit_qty` akan memakai angka baru ini.
 */
export const DEFAULT_MONTHLY_QUOTA = 10;

// `export const` dua konstanta di bawah ini sama-sama literal angka. Dipakai oleh monthlyQuotaForTier, planInfo.ts
// (teks harga), dan tes backend.
/**
 * Kuota draf AI bulanan per paket (keputusan 26 November 2026): Free 10, Pro 100.
 * Angka yang berlaku adalah kolom `subscriptions.monthly_quota`. Database mengisinya dari paket lewat trigger di
 * database/migrations/DRAFT_2026-11-26_pro_monthly_quota_100.sql (saat baris dibuat dan saat `ai_model_tier` berubah).
 * Konstanta ini hanya dipakai untuk teks harga dan nilai cadangan tampilan, bukan untuk menegakkan batas.
 */
export const FREE_MONTHLY_QUOTA = 10;
export const PRO_MONTHLY_QUOTA = 100;

/**
 * monthlyQuotaForTier : kuota bulanan bawaan untuk satu paket.
 * Parameter : `tier` (unknown; biasanya string "free" atau "pro" dari kolom `ai_model_tier`).
 * Nilai kembali : 100 bila tier (setelah trim dan huruf kecil) tepat "pro", selain itu 10.
 * Kasus tepi : null, undefined, angka, atau teks aneh dianggap Free. "PRO " (huruf besar, spasi) tetap Pro.
 * Kalau diubah: mengganti perbandingan `=== "pro"` mengubah siapa yang dianggap berhak 100 draf pada tampilan.
 */
/** Kuota draf bulanan bawaan sebuah paket. Paket selain "pro" (termasuk kosong) dianggap Free. */
export function monthlyQuotaForTier(tier: unknown): number {
  /**
   * Paket "pro" (huruf besar atau kecil, spasi di ujung diabaikan) mendapat 100 draf per bulan; selain itu (free, kosong, null) mendapat 10.
   * Contoh: `monthlyQuotaForTier(" Pro ")` menghasilkan 100; `monthlyQuotaForTier(undefined)` menghasilkan 10.
   * Kalau diubah: bila `.toLowerCase()` dihapus, "Pro" dari data yang huruf besarnya berbeda salah dikenali sebagai Free.
   */
  return typeof tier === "string" && tier.trim().toLowerCase() === "pro" ? PRO_MONTHLY_QUOTA : FREE_MONTHLY_QUOTA;
}

/**
 * QuotaSummary : bentuk tetap hasil pembacaan kuota yang dipakai UI dan Edge Function.
 *   - quota     : batas draf per bulan untuk pengguna ini.
 *   - used      : draf yang sudah terpakai bulan ini.
 *   - remaining : sisa draf (quota - used, tidak negatif).
 *   - allowed   : true bila pengguna masih boleh membuat draf.
 */
export interface QuotaSummary {
  /** Allowed drafts per month (subscriptions.daily_apply_quota is the column the database functions use). */
  quota: number;
  // Jumlah draf AI yang sudah dipakai bulan ini.
  used: number;
  // Sisa draf bulan ini.
  remaining: number;
  // Boleh membuat draf lagi atau tidak.
  allowed: boolean;
}

/**
 * count : mengubah nilai mentah dari RPC menjadi bilangan bulat tidak negatif, atau undefined bila tidak valid.
 * PostgREST kadang mengirim angka bigint sebagai string, maka string tidak kosong ikut dikonversi dengan Number().
 * Langkah: (1) string tidak kosong -> Number(string), selain itu pakai nilai apa adanya; (2) harus bertipe number,
 * berhingga, dan >= 0; (3) `Math.floor` membuang pecahan. Selain itu undefined (supaya `??` di bawah mencoba
 * sumber berikutnya).
 */
const count = (v: unknown): number | undefined => {
  // Ubah teks angka ("7") menjadi angka; nilai angka dibiarkan; teks kosong tidak dianggap angka.
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  // Terima hanya angka berhingga dan tidak negatif, dibulatkan ke bawah; selain itu undefined supaya `??` jatuh ke nilai berikutnya.
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined;
};

/**
 * parseQuotaStatus : menormalkan hasil `get_quota_status` atau `consume_monthly_apply` menjadi QuotaSummary.
 *
 * Parameter : `raw` (unknown) bisa array baris, satu baris objek, null, atau kosong.
 * Nilai kembali : QuotaSummary yang selalu lengkap (tidak pernah melempar galat).
 *
 * Langkah kerja:
 *   1. Ambil baris pertama bila array, atau pakai objeknya langsung.
 *   2. Tidak ada baris yang valid -> kuota bawaan 10, terpakai 0, sisa 10, allowed true (akun baru).
 *   3. `quota` = `limit_qty` (nama kolom kuota dari RPC), kalau tidak ada coba `limit`, kalau tidak ada 10.
 *   4. `used` = kolom `used` atau 0.
 *   5. `remaining` = kolom `remaining` bila ada, kalau tidak dihitung `quota - used` (minimal 0).
 *   6. `allowed` = nilai boolean dari RPC bila ada, kalau tidak `remaining > 0`.
 *
 * Efek samping : tidak ada (fungsi murni).
 * Kalau diubah: mengubah `raw[0]` ke `raw` mengembalikan bug lama (kuota tidak pernah terbaca dari array).
 * Mengganti urutan `limit_qty ?? limit` mengubah kolom mana yang dipercaya lebih dulu.
 */
/** Normalise a get_quota_status / consume_monthly_apply result (array of rows, one row, or empty). */
export function parseQuotaStatus(raw: unknown): QuotaSummary {
    // `any` dipakai sengaja karena bentuk baris RPC bervariasi; setiap field divalidasi lewat count() di bawah.
  const row: any = Array.isArray(raw) ? raw[0] : raw;
  /**
   * Konsep: fungsi database (RPC) yang dideklarasikan `returns table` dikirim PostgREST sebagai LARIK berisi satu baris, bukan objek tunggal. Fungsi ini menerima apa pun bentuknya dan menormalkannya.
   * Contoh masukan: `[{ allowed: true, used: 3, limit_qty: 10, remaining: 7 }]` menghasilkan `{ quota: 10, used: 3, remaining: 7, allowed: true }`; masukan `[]` atau null menghasilkan kuota bawaan 10, terpakai 0, boleh.
   * Perhatikan: bila tidak ada baris yang bisa dibaca, hasilnya "boleh" (fail-open). Alasan pastinya tidak tercatat di kode; kemungkinan agar kegagalan membaca kuota tidak mengunci semua pengguna.
   * Kalau diubah: bila baris diperlakukan sebagai objek (tanpa `raw[0]`), `row.remaining` menjadi undefined dan pemeriksaan kuota diam-diam mati (bug yang melatarbelakangi file ini).
   */
  if (!row || typeof row !== "object") {
    // Tidak ada baris: kembalikan kuota bawaan dan izinkan.
    return { quota: DEFAULT_MONTHLY_QUOTA, used: 0, remaining: DEFAULT_MONTHLY_QUOTA, allowed: true };
  }
    // `??` = ambil nilai kanan hanya bila kiri null/undefined. Rantainya: limit_qty, lalu limit, lalu 10.
  // Batas kuota: kolom `limit_qty`, atau `limit`, atau bawaan 10 bila keduanya tidak valid.
  const quota = count(row.limit_qty) ?? count(row.limit) ?? DEFAULT_MONTHLY_QUOTA;
  // Jumlah terpakai; 0 bila tidak terbaca.
  const used = count(row.used) ?? 0;
  // Sisa: nilai dari database, atau dihitung sendiri (kuota dikurangi terpakai, minimal 0).
  const remaining = count(row.remaining) ?? Math.max(0, quota - used);
  // Izin: nilai boolean dari database bila ada; selain itu benar bila sisa lebih dari 0.
  const allowed = typeof row.allowed === "boolean" ? row.allowed : remaining > 0;
  // Kembalikan ringkasan yang sudah bersih.
  return { quota, used, remaining, allowed };
}

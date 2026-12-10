/**
 * subscriptionStore.ts : tipe paket langganan, daftar harga, dan simulasi alur pembayaran (struk demo di browser).
 *
 * PERAN
 * Paket pengguna (Free, Pro, Kampus) yang SEBENARNYA dibaca dari database lewat `src/hooks/useSubscription.ts`. File ini hanya memuat: tipe `PlanTier` dan `PaymentMethod`,
 * tabel harga `PLAN_PRICE`, fungsi `planFromRow` yang menerjemahkan satu baris tabel `subscriptions` menjadi paket, dan simulasi pembayaran yang menyimpan struk demo di
 * `localStorage`. Simulasi itu TIDAK mengubah paket di database (hanya tampilan struk).
 *
 * POSISI DI ALUR APPLIFY
 * - `src/hooks/useSubscription.ts` memanggil `planFromRow`.
 * - `src/routes/subscription.tsx`, `settings.tsx`, `payment.tsx`, dan `payment.success.tsx` memakai `PLAN_PRICE`, `PlanTier`, `parsePlanSearch`, `activateSimulatedCheckout`,
 *   `useSimulatedCheckout`. Halaman pembayaran hanya terbuka bila `VITE_ENABLE_BILLING=true` (komentar lama).
 * - Tes penjaga: `tests/planInfo.test.ts`, `tests/proMonthlyQuota.test.ts`, `tests/navigation.test.ts`, `tests/paymentSuccessHonesty.test.ts`.
 *
 * ANALOGI LARAVEL / MYSQL
 * `planFromRow` seperti accessor `getPlanAttribute()` pada model `Subscription`. `PLAN_PRICE` seperti `config/plans.php`. Simulasi pembayaran seperti seeder/demo
 * yang menulis struk palsu ke session, tanpa menyentuh tabel `subscriptions` (yang hanya boleh ditulis server dengan service_role, bukan browser).
 *
 * DAFTAR ISI
 * - `PlanTier`, `PaymentMethod`, `SubscriptionState` : tipe.
 * - `parsePlanSearch(raw)`    : memvalidasi parameter `?plan=`.
 * - `PLAN_PRICE`              : harga tiap paket.
 * - `planFromRow(row)`        : paket dari satu baris `subscriptions`.
 * - `readFromStorage`, `writeToStorage` : baca dan tulis struk simulasi di `localStorage`.
 * - `activateSimulatedCheckout(tier, method)` : membuat struk simulasi.
 * - `useSimulatedCheckout()`  : hook React untuk membaca struk dan ikut berubah saat struk berubah.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Apakah pengguna bisa memberi dirinya paket Pro dengan simulasi ini?"
 *    Jawab: tidak. Simulasi hanya menulis `localStorage` di browser sendiri. Paket yang berlaku dibaca dari tabel `subscriptions`, yang hanya bisa ditulis server.
 *    Tes `proMonthlyQuota.test.ts` menjaga agar browser tidak menulis tabel itu.
 * 2. "Kenapa `planFromRow` memeriksa `ai_model_tier`, bukan `plan_name`?"
 *    Jawab: Edge Function dan worker memilih model AI dari `ai_model_tier`, jadi kolom itu yang menentukan; `plan_name` hanya dipakai untuk membedakan paket Kampus.
 * 3. "Kenapa harga Kampus tidak ditampilkan?"
 *    Jawab: tarifnya tidak ada di kode maupun dokumen keuangan (per jumlah mahasiswa), jadi ditampilkan "Hubungi kami" (komentar lama).
 */
// `react` = pustaka tampilan Applify. Dua hook yang dipakai di file ini:
// - `useState`  : "kotak ingatan" di dalam komponen. Dipanggil `const [nilai, setNilai] = useState(awal)`; mengubah nilai lewat `setNilai` membuat komponen digambar ulang.
// - `useEffect` : menjalankan kode di LUAR proses menggambar (mis. memasang pendengar event). Fungsi yang dikembalikannya dipanggil saat komponen dilepas ("cleanup"). Array kedua
//   (dependency) menentukan kapan efek berjalan ulang; `[]` berarti hanya sekali saat komponen muncul.
// Aturan hook: hanya boleh dipanggil di tingkat atas komponen atau hook lain (bukan di dalam if/loop).
import { useEffect, useState } from "react";

// Paket dan kuota pengguna dibaca dari database (tabel `subscriptions` dan RPC `get_quota_status`), lewat
// src/hooks/useSubscription.ts. File ini hanya memuat tipe, daftar harga, dan simulasi alur pembayaran.
//
// Simulasi pembayaran (activateSimulatedCheckout dan seterusnya) hanya dipakai halaman /payment dan
// /payment/success, yang tertutup kecuali VITE_ENABLE_BILLING=true. Ia menulis ke localStorage untuk
// menampilkan struk demo dan TIDAK mengubah paket pengguna di database.

/**
 * Tiga paket: "free", "pro", "kampus" (union type: nilai hanya boleh salah satunya).
 */
export type PlanTier = "free" | "pro" | "kampus";
/**
 * Metode pembayaran simulasi: gopay, ovo, dana, qris.
 */
export type PaymentMethod = "gopay" | "ovo" | "dana" | "qris";

/**
 * Memvalidasi nilai parameter query `?plan=` di rute pembayaran (47.6 FE-25).
 *
 * Parameter: `raw` (`unknown`). Nilai kembali: "free", "pro", atau "kampus" bila persis salah satunya; selain itu `undefined`.
 * Kalau diubah: bila validasi dihapus, nilai sembarang dari URL ikut dipakai sebagai kunci ke `PLAN_PRICE`.
 */
/** Validasi parameter query `?plan=` di rute pembayaran agar nilai asing diabaikan (47.6 FE-25). */
export function parsePlanSearch(raw: unknown): PlanTier | undefined {
  return raw === "free" || raw === "pro" || raw === "kampus" ? raw : undefined;
}

/**
 * Struk simulasi: paket, metode bayar, waktu aktif, waktu berakhir, id transaksi. Semua boleh `null` (belum ada struk).
 */
export interface SubscriptionState {
  tier: PlanTier;
  paymentMethod: PaymentMethod | null;
  activatedAt: string | null;
  expiresAt: string | null;
  transactionId: string | null;
}

// Kunci `localStorage` untuk struk, dan nama event kustom (`CustomEvent`) untuk memberi tahu komponen lain di tab yang sama. `_v1` = versi format struk.
const STORAGE_KEY = "applify_subscription_v1";
const EVENT_NAME = "applify:subscription-change";

/**
 * Harga per paket. `Record<PlanTier, {...}>` = objek yang wajib punya tepat tiga kunci paket, masing-masing berisi `amount` (angka rupiah), `label` (teks tampilan), `period` (keterangan).
 * Kalau diubah: label Pro dijaga tes `planInfo.test.ts` dan harus sama dengan halaman depan (`routes/index.tsx`); `amount` Kampus 0 aman karena halaman pembayaran menolak paket kampus.
 */
export const PLAN_PRICE: Record<PlanTier, { amount: number; label: string; period: string }> = {
  free: { amount: 0, label: "Gratis", period: "selamanya" },
  pro: { amount: 69000, label: "Rp 69.000", period: "/bulan" },
  // Tarif Kampus tidak ada di kode maupun dokumen keuangan (Laporan-Keuangan-Applify memuat paket Silver, Gold, dan
  // Platinum per jumlah mahasiswa, bukan satu angka tetap). Karena itu tidak ada harga yang ditampilkan: paket ini
  // dibahas lewat tim Applify (UX-P7-07). amount 0 aman karena halaman pembayaran menolak paket kampus.
  kampus: { amount: 0, label: "Hubungi kami", period: "" },
};

/**
 * Menentukan paket dari satu baris tabel `subscriptions`.
 *
 * Parameter: `row` (hanya `ai_model_tier` dan `plan_name`, boleh null). Nilai kembali: `PlanTier`.
 * Langkah: tidak ada baris -> "free"; `plan_name` (huruf kecil) "kampus" -> "kampus"; `ai_model_tier` (huruf kecil) "pro" -> "pro"; selain itu "free".
 * `String(x ?? "")` aman terhadap null/undefined/angka.
 * Padanan SQL: `SELECT plan_name, ai_model_tier FROM subscriptions WHERE user_id = :pengguna` lalu diterjemahkan di JavaScript.
 * Efek samping: tidak ada.
 * Kalau diubah: memeriksa `plan_name` lebih dulu untuk "pro" bisa memberi paket Pro pada baris yang model AI-nya bukan Pro.
 */
/**
 * Paket dari satu baris `subscriptions`. Edge Function dan worker memilih model AI dari `ai_model_tier`,
 * jadi kolom itu yang menentukan; `plan_name` hanya membedakan paket Kampus. Baris kosong berarti Free.
 */
export function planFromRow(row: { ai_model_tier?: unknown; plan_name?: unknown } | null | undefined): PlanTier {
  if (!row) return "free";
  if (String(row.plan_name ?? "").toLowerCase() === "kampus") return "kampus";
  return String(row.ai_model_tier ?? "").toLowerCase() === "pro" ? "pro" : "free";
}

// Keadaan awal: paket free, tanpa struk.
const DEFAULT_STATE: SubscriptionState = {
  tier: "free",
  paymentMethod: null,
  activatedAt: null,
  expiresAt: null,
  transactionId: null,
};

/**
 * Membaca struk dari `localStorage`. Nilai kembali: `SubscriptionState`; keadaan awal bila tidak ada `window` (Node/tes), tidak ada data, atau JSON rusak.
 * `{ ...DEFAULT_STATE, ...parsed }`: spread menggabungkan dua objek (yang kedua menimpa yang pertama), sehingga bidang yang hilang di data lama tetap terisi.
 * `Partial<SubscriptionState>` = semua bidang opsional (karena data lama mungkin tidak lengkap).
 */
function readFromStorage(): SubscriptionState {
  if (typeof window === "undefined") return DEFAULT_STATE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<SubscriptionState>;
    return { ...DEFAULT_STATE, ...parsed };
  } catch {
    return DEFAULT_STATE;
  }
}

/**
 * Menyimpan struk ke `localStorage` lalu menyiarkan event `applify:subscription-change` supaya komponen lain di tab yang sama langsung memperbarui diri
 * (event `storage` bawaan browser hanya terbit di tab LAIN). Efek samping: menulis `localStorage`, memicu event.
 */
function writeToStorage(state: SubscriptionState) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: state }));
}

/**
 * Membuat struk simulasi. Tidak mengubah paket di database.
 *
 * Parameter: `tier`, `method`. Nilai kembali: `SubscriptionState` yang baru disimpan.
 * Langkah: waktu aktif = sekarang; waktu berakhir = sekarang (free), +1 bulan (pro), atau +6 bulan (kampus) lewat `setMonth(getMonth() + n)`; id transaksi =
 * `TRX-` + waktu dalam milidetik diubah ke basis 36 huruf besar (`toString(36).toUpperCase()`); simpan lewat `writeToStorage`.
 * Kalau diubah: mengubah angka bulan hanya mengubah tanggal di struk demo, bukan masa berlaku asli.
 */
/** SIMULASI demo: menyimpan struk di localStorage. Tidak mengubah paket di database. */
export function activateSimulatedCheckout(tier: PlanTier, method: PaymentMethod) {
  const now = new Date();
  const expires = new Date(now);
  if (tier === "pro") expires.setMonth(expires.getMonth() + 1);
  if (tier === "kampus") expires.setMonth(expires.getMonth() + 6);
  const next: SubscriptionState = {
    tier,
    paymentMethod: method,
    activatedAt: now.toISOString(),
    expiresAt: expires.toISOString(),
    transactionId: `TRX-${now.getTime().toString(36).toUpperCase()}`,
  };
  writeToStorage(next);
  return next;
}

/**
 * Hook React: membaca struk simulasi dan ikut berubah saat struk berubah (hanya dipakai halaman /payment/success).
 *
 * Konsep (pertama kali di file ini): HOOK = fungsi khusus React berawalan `use` yang menyambungkan komponen ke fitur React (state, efek). Tiap panggilan harus berurutan sama di setiap render.
 * Langkah:
 * 1. `useState(() => readFromStorage())`: state awal dihitung SEKALI lewat fungsi (lazy initializer), tidak di tiap render.
 * 2. `useEffect(..., [])`: sekali saat komponen muncul, memasang dua pendengar: event kustom (struk dibuat di tab ini) dan event `storage` (struk berubah di tab lain, dicek lewat `e.key`).
 * 3. Fungsi yang dikembalikan efek (cleanup) melepas dua pendengar saat komponen hilang, supaya tidak bocor.
 * Efek samping: memasang dan melepas event listener pada `window`.
 * Kalau diubah: menghapus cleanup membuat pendengar menumpuk tiap kali halaman dibuka; mengganti `[]` dengan variabel membuat pendengar dipasang ulang saat variabel berubah.
 */
/** Struk simulasi terakhir (hanya untuk halaman /payment/success). */
export function useSimulatedCheckout(): SubscriptionState {
  const [state, setState] = useState<SubscriptionState>(() => readFromStorage());
  useEffect(() => {
    // `(e as CustomEvent<SubscriptionState>).detail`: type assertion; event kustom membawa struk di properti `detail`. Bila kosong, baca ulang dari `localStorage`.
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<SubscriptionState>).detail;
      setState(detail ?? readFromStorage());
    };
    const storageHandler = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setState(readFromStorage());
    };
    window.addEventListener(EVENT_NAME, handler);
    window.addEventListener("storage", storageHandler);
    return () => {
      window.removeEventListener(EVENT_NAME, handler);
      window.removeEventListener("storage", storageHandler);
    };
  }, []);
  return state;
}

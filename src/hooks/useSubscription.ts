/**
 * useSubscription.ts : hook React yang memuat paket langganan (Free/Pro/Kampus) dan sisa kuota draf AI pengguna.
 *
 * PERAN
 * Menjawab dua pertanyaan untuk layar mana pun yang butuh: "pengguna ini paket apa?" dan "sisa kuota draf AI
 * bulan ini berapa?". Jawabannya hanya dibaca dari database (tabel `subscriptions` dan fungsi Postgres
 * `get_quota_status`), tidak dari penyimpanan lokal peramban. Bila pembacaan gagal, hook mengisi `error`, bukan menebak paket.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipanggil oleh `src/routes/jobs.tsx` (kartu sisa kuota draf di halaman Lowongan), `src/routes/settings.tsx`
 *   (ringkasan paket) dan `src/routes/subscription.tsx` (halaman paket).
 * - Hook ini memanggil: `supabase` (klien di `src/lib/supabase.ts`), `useAuth` (siapa pengguna yang login, di
 *   `src/contexts/AuthContext.tsx`), `planFromRow` (`src/lib/subscriptionStore.ts`), `parseQuotaStatus`
 *   (`src/lib/quotaStatus.ts`, memakai kode bersama dengan Edge Function), `describeError` (`src/lib/authErrors.ts`).
 * - Di mode demo (`VITE_MOCK_MODE=true`) data diambil dari `src/mocks/mockData.ts`, tidak ada panggilan ke server.
 *
 * ANALOGI LARAVEL / MYSQL
 * Seperti sebuah service di Laravel yang menjalankan `Subscription::where('user_id', $id)->first()` lalu
 * `DB::select('call get_quota_status(?)', [$id])` (stored procedure), digabung menjadi satu paket data untuk view.
 * Bedanya, di sini "view"-nya (komponen React) otomatis digambar ulang bila nilai di hook berubah.
 *
 * DAFTAR ISI
 * - `AccountPlan`      : bentuk nilai yang dikembalikan hook.
 * - `useSubscription`  : hook utama (state, efek pemuatan, fungsi `reload`).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Apa fungsi `nonce`? Kenapa bukan memanggil fungsi muat langsung?"
 *    Jawab: `nonce` hanyalah angka pencacah. `reload()` menaikkannya, dan karena `nonce` ada di array dependensi
 *    efek, React menjalankan efek pemuatan lagi. Dengan begitu seluruh logika memuat tetap berada di satu tempat
 *    (di dalam efek), dan pemanggil cukup menyebut `reload()`.
 * 2. "Kenapa dua permintaan dijalankan dengan `Promise.all`?"
 *    Jawab: kueri paket dan RPC kuota tidak saling bergantung, jadi dijalankan bersamaan supaya total waktu tunggu
 *    sama dengan yang paling lambat, bukan jumlah keduanya.
 * 3. "Kalau RPC kuota gagal tetapi paket berhasil dibaca, apa jadinya?"
 *    Jawab: paket tetap tampil, `quota` menjadi `null` ("belum diketahui"). Hanya galat pada tabel `subscriptions`
 *    yang dilempar dan mengisi `error`.
 * 4. "Kenapa `select` hanya meminta `expires_at`, bukan `current_period_end`?"
 *    Jawab: kolom di database production bernama `expires_at`. Meminta kolom yang tidak ada membuat PostgREST
 *    menjawab 400 dan kartu kuota gagal (lihat komentar di dalam efek).
 */

// Hook bawaan React.
// - useState: kotak ingatan komponen; mengubah nilainya memicu render ulang.
// - useEffect: kode yang dijalankan sesudah render; dijalankan lagi hanya bila nilai di array dependensinya berubah.
// - useCallback: membuat sebuah fungsi "diingat" sehingga identitasnya sama di antara render (selama dependensinya tetap).
// Aturan hook: hanya dipanggil di tingkat paling atas komponen atau hook lain, tidak di dalam if/loop/fungsi biasa.
import { useCallback, useEffect, useState } from "react";
// Klien Supabase (satu instans bersama) untuk membaca database. Mirip koneksi DB Laravel yang sudah terkonfigurasi.
// `@/` = alias folder `src/`.
import { supabase } from "@/lib/supabase";
// Fungsi pembaca saklar mode demo: true bila variabel build VITE_MOCK_MODE bernilai "true".
import { isMockMode } from "@/lib/appConfig";
// Data langganan contoh untuk mode demo (seperti seeder/factory di Laravel).
import { mockSubscription } from "@/mocks/mockData";
// parseQuotaStatus: merapikan hasil fungsi `get_quota_status` (PostgREST mengirim array berisi satu baris) menjadi
// objek `{ quota, used, remaining, allowed }`. `type QuotaSummary` = tipe bentuk objek itu (hanya untuk TypeScript).
import { parseQuotaStatus, type QuotaSummary } from "@/lib/quotaStatus";
// planFromRow: menentukan "free" | "pro" | "kampus" dari satu baris tabel `subscriptions`. `PlanTier` = tipe gabungan ketiganya.
import { planFromRow, type PlanTier } from "@/lib/subscriptionStore";
// Mengubah galat Supabase/jaringan menjadi kalimat Indonesia yang dimengerti pengguna.
import { describeError } from "@/lib/authErrors";
// Hook milik AuthContext: memberi tahu pengguna yang sedang login (`user`, termasuk `user.id`). Mirip `Auth::user()` di Laravel.
import { useAuth } from "@/contexts/AuthContext";

/**
 * Bentuk nilai yang dikembalikan `useSubscription()`. `interface` = kontrak tipe TypeScript (tidak ada di runtime).
 * - `tier`      : paket aktif. Nilai awal "free" sampai data terbaca.
 * - `periodEnd` : akhir periode langganan (string tanggal ISO) atau `null`.
 * - `loading`   : true selama proses memuat berjalan.
 * - `error`     : kalimat galat bila memuat gagal; string kosong bila tidak ada galat.
 * - `reload`    : fungsi untuk memuat ulang (dipanggil setelah mis. kuota dipakai).
 * - `quota`     : ringkasan kuota draf bulan ini, atau `null` bila belum diketahui.
 */
export interface AccountPlan {
  tier: PlanTier; // paket aktif: "free", "pro", atau "kampus"
  /** akhir periode langganan dari `subscriptions.expires_at`, bila ada */
  periodEnd: string | null;
  loading: boolean; // true selama data sedang dibaca
  error: string; // pesan galat; string kosong berarti tidak ada galat
  reload: () => void; // fungsi untuk memuat ulang data
  /** kuota draf AI bulan ini dari RPC get_quota_status; null = belum diketahui */
  quota: QuotaSummary | null;
}

/**
 * Hook: memuat paket dan kuota pengguna yang sedang login.
 *
 * Parameter: tidak ada (identitas pengguna diambil dari `useAuth()`).
 * Nilai kembali: `AccountPlan`.
 *
 * Langkah kerja:
 * 1. Ambil pengguna dari `useAuth()`; siapkan enam state (`tier`, `periodEnd`, `quota`, `loading`, `error`, `nonce`).
 * 2. `useEffect` berjalan saat `nonce` atau `user?.id` berubah (array dependensi). Di dalamnya fungsi `async`
 *    dipanggil langsung sebagai IIFE, karena callback `useEffect` sendiri tidak boleh `async`.
 * 3. Mode demo: isi `tier` dan `quota` dari data contoh lalu selesai.
 * 4. Tanpa pengguna login: kosongkan state (kembali ke Free, tanpa kuota). Ini mencegah paket akun lama
 *    tertinggal di layar setelah logout atau ganti akun (catatan lama: BS-07).
 * 5. Ada pengguna: baca tabel `subscriptions` dan RPC `get_quota_status` bersamaan lewat `Promise.all`.
 * 6. Galat tabel `subscriptions` dilempar (masuk `catch`, mengisi `error`). Galat RPC kuota hanya membuat `quota` null.
 * 7. `finally` mematikan `loading` (bila efek masih berlaku). Fungsi pembersih efek membalik `alive` ke false.
 * 8. `reload` dibuat dengan `useCallback` dan hanya menaikkan `nonce` supaya efek di atas berjalan ulang.
 *
 * Kasus tepi: pengguna logout di tengah pemuatan (jawaban lama dibuang berkat `alive`); baris `subscriptions`
 * tidak ada (`maybeSingle` mengembalikan `null`, `planFromRow(null)` = "free"); `expires_at` kosong -> `periodEnd` null.
 * Efek samping: dua panggilan jaringan ke Supabase per pemuatan (SELECT dan RPC); memanggil beberapa `setState`.
 *
 * Kalau diubah:
 * - Menghapus `user?.id` dari array dependensi membuat paket tidak berubah saat pengguna ganti akun.
 * - Mengganti `maybeSingle()` dengan `single()` membuat pengguna tanpa baris langganan mendapat galat, bukan Free.
 */
/**
 * Paket dan kuota pengguna, hanya dari database: tabel `subscriptions` (kolom ai_model_tier, plan_name) dan RPC
 * `get_quota_status`. Tidak membaca penyimpanan browser. Gagal membaca berarti `error` terisi, bukan paket tebakan.
 */
export function useSubscription(): AccountPlan {
  // Destructuring: mengambil properti `user` dari objek yang dikembalikan `useAuth()`.
  const { user } = useAuth();
  // Pola `const [nilai, setNilai] = useState(awal)`: `nilai` dibaca saat render, `setNilai(baru)` mengubahnya dan memicu render
  // ulang. `<PlanTier>` = generic TypeScript yang menyatakan tipe nilai state. Awal "free" supaya UI punya nilai aman sebelum data tiba.
  const [tier, setTier] = useState<PlanTier>("free");
  const [periodEnd, setPeriodEnd] = useState<string | null>(null); // akhir periode langganan (kolom expires_at); null bila tidak ada
  const [quota, setQuota] = useState<QuotaSummary | null>(null); // ringkasan kuota draf AI bulan ini; null = belum diketahui
  const [loading, setLoading] = useState(true); // awal true karena efek di bawah langsung membaca data
  const [error, setError] = useState(""); // pesan galat; awal kosong
  // Pencacah pemicu muat ulang. Dipakai sebagai dependensi efek; menaikkannya (lewat `reload`) menjalankan efek lagi.
  const [nonce, setNonce] = useState(0);

  // Efek pemuatan. Dijalankan sesudah render pertama, dan lagi tiap kali `nonce` atau `user?.id` berubah (lihat array
  // dependensi di akhir efek). Mirip `$this->load()` yang otomatis dipanggil ulang bila input berubah.
  useEffect(() => {
    // Penanda "efek ini masih berlaku". Fungsi pembersih di akhir efek mengubahnya jadi false. Dicek sebelum tiap
    // setState sesudah `await`, supaya jawaban terlambat dari efek lama tidak menimpa data yang lebih baru.
    let alive = true;
    // IIFE (fungsi yang langsung dipanggil) bertipe async, agar bisa memakai `await` di dalam efek.
    (async () => {
      setLoading(true); // mulai memuat: nyalakan penanda loading
      setError(""); // hapus galat dari pembacaan sebelumnya
      try { // coba baca; galat apa pun ditangkap di catch
        // Mode demo: pakai data contoh, jangan sentuh server. `remaining` dihitung dari kuota bulanan dikurangi yang terpakai.
        if (isMockMode()) {
          // Efek ini sudah diganti sebelum selesai: jangan menulis state lagi.
          if (!alive) return;
          setTier(planFromRow(mockSubscription)); // paket dari data contoh
          setQuota({ quota: mockSubscription.monthly_quota, used: mockSubscription.used_quota, remaining: mockSubscription.monthly_quota - mockSubscription.used_quota, allowed: true }); // kuota contoh: sisa = kuota bulanan dikurangi terpakai
          return; // selesai tanpa menyentuh server
        }
        // Tidak ada pengguna login: kembalikan state ke nilai bawaan lalu keluar (tanpa permintaan jaringan).
        // `user?.id` = optional chaining: bila `user` null/undefined hasilnya undefined, bukan galat.
        // BS-07: bersihkan state paket & kuota segera ketika sesi logout / berpindah akun.
        if (!user?.id) {
          // Efek sudah diganti: hentikan.
          if (!alive) return;
          setTier("free"); // kembali ke paket bawaan "free"
          setPeriodEnd(null); // tidak ada tanggal akhir periode
          setQuota(null); // kuota tidak diketahui
          return; // selesai: tidak ada yang dibaca dari server
        }
        // Destructuring array hasil `Promise.all`: dua permintaan jalan paralel; `sub` = hasil kueri paket, `q` = hasil RPC kuota.
        // Hasil Supabase berbentuk `{ data, error }` (tidak melempar sendiri), jadi galat dicek manual setelahnya.
        const [sub, q] = await Promise.all([
          // Padanan SQL: SELECT plan_name, ai_model_tier, expires_at FROM subscriptions WHERE user_id = :id LIMIT 1.
          // `.maybeSingle()` = hasil boleh 0 baris (data null) atau 1 baris; lebih dari 1 baris menjadi galat.
          // Kolom produksi bernama expires_at. current_period_end hanya ada di database/schema.sql (drift tercatat di
          // database/snapshots/schema-diff-2026-10-03.txt); memintanya membuat PostgREST menjawab 400 dan kartu kuota gagal.
          // Kalau diubah: menghapus `.eq("user_id", user.id)` membuat query tidak lagi dibatasi ke pengguna ini di sisi aplikasi (pembatasan RLS di database tidak dicek di file ini). Mengganti `.maybeSingle()` dengan `.single()` membuat pengguna tanpa baris langganan mendapat galat, bukan null.
          // Cara lain yang hasilnya sama: `.then()` berantai menggantikan `await Promise.all`; await dipilih agar kode terbaca berurutan.
          supabase.from("subscriptions").select("plan_name, ai_model_tier, expires_at").eq("user_id", user.id).maybeSingle(),
          // RPC = memanggil fungsi Postgres. Padanan: SELECT * FROM get_quota_status(:user_id). Fungsinya didefinisikan di
          // database/rpc.sql dan mengembalikan satu baris (allowed, used, limit_qty, remaining).
          supabase.rpc("get_quota_status", { p_user_id: user.id }),
        ]);
        // Galat membaca paket dilempar ke `catch` di bawah supaya `error` terisi dan pengguna tahu pembacaan gagal.
        if (sub.error) throw new Error(sub.error.message);
        // Efek sudah diganti selagi menunggu jawaban: buang hasil ini agar tidak menimpa data yang lebih baru.
        if (!alive) return;
        setTier(planFromRow(sub.data)); // paket ditentukan dari baris langganan (kosong berarti "free")
        // `as { ... } | null` = type assertion: memberi tahu TypeScript bentuk datanya (tipe hasil query tidak menyebut `expires_at`).
        // `?.` ambil properti hanya bila objeknya ada; `?? null` = bila hasilnya undefined/null pakai null (beda dari `||`, yang juga menimpa 0 dan "").
        setPeriodEnd((sub.data as { expires_at?: string | null } | null)?.expires_at ?? null);
        // Galat RPC tidak dilempar: kuota jadi `null` ("belum diketahui") sementara paket tetap tampil. Ternary `? :` = if/else satu baris.
        setQuota(q.error ? null : parseQuotaStatus(q.data));
      } catch (err) { // galat dari blok try
        // Galat apa pun dari blok `try` (termasuk yang dilempar di atas) diterjemahkan ke kalimat Indonesia dan disimpan di `error`.
        if (alive) setError(describeError(err, "Paket dan kuotamu belum bisa dimuat."));
      } finally { // selalu jalan, sukses maupun gagal
        // `finally` selalu jalan, juga setelah `return` di dalam `try` (mode demo, tanpa pengguna). Karena itu `loading` selalu dimatikan.
        if (alive) setLoading(false);
      }
    })(); // akhir fungsi async yang langsung dipanggil (tanda kurung kosong di belakang)
    // Fungsi pembersih efek: dipanggil React sebelum efek berikutnya atau saat komponen dilepas.
    return () => {
      // Tandai efek ini tidak berlaku lagi.
      alive = false;
    };
  }, [nonce, user?.id]); // efek jalan ulang bila nonce (tombol muat ulang) atau id pengguna berubah (login atau logout)

  // `useCallback(fungsi, [])` menjaga `reload` tetap objek fungsi yang sama di semua render (array dependensi kosong).
  // Gunanya: komponen yang memakai `reload` sebagai dependensi efek tidak terpicu terus. `(n) => n + 1` = updater
  // fungsional: menaikkan nilai terbaru, bukan nilai yang tertangkap saat fungsi dibuat.
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  // Mengembalikan objek berbentuk `AccountPlan` (shorthand properti: `{ tier }` berarti `{ tier: tier }`).
  return { tier, periodEnd, quota, loading, error, reload };
}

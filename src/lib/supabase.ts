/**
 * supabase.ts: membuat SATU klien Supabase untuk seluruh frontend.
 *
 * PERAN
 * Frontend Applify tidak punya server PHP sendiri seperti aplikasi Laravel. Browser pengguna bicara langsung ke
 * Supabase (Postgres + Auth + Storage + Edge Function) lewat objek `supabase` yang dibuat di file ini. Semua file
 * lain cukup `import { supabase } from "@/lib/supabase"`, lalu memanggil `supabase.from("tabel")...`,
 * `supabase.auth...`, atau `supabase.functions.invoke(...)`. Karena modul JavaScript hanya dievaluasi sekali,
 * semua pemanggil memakai objek klien yang sama (pola singleton).
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh hampir semua lapisan frontend: `src/contexts/AuthContext.tsx` (login dan sesi),
 * `src/hooks/useSubscription.ts` (paket dan kuota), `src/components/AIApplyModal.tsx`, serta rute di `src/routes/*`
 * (dashboard, subscription, skill-radar, automation-settings, login, dan lainnya). File ini sendiri tidak memanggil
 * apa pun selain pustaka `@supabase/supabase-js`.
 *
 * ANALOGI LARAVEL/MYSQL
 * Mirip gabungan `config/database.php` + `.env` (alamat dan kunci koneksi) dengan satu instance koneksi DB yang
 * dipakai bersama (seperti facade `DB::`). Bedanya, koneksi ini dibuat di browser, jadi yang dipakai adalah kunci
 * "anon" yang memang boleh publik. Akses data dijaga oleh Row Level Security (RLS) di Postgres, bukan oleh kunci
 * ini. RLS mirip `Policy`/`Gate` Laravel, tetapi ditulis sebagai aturan SQL di dalam basis data.
 *
 * DAFTAR ISI
 * - `supabaseUrl`      : alamat proyek Supabase (dari env `VITE_SUPABASE_URL`).
 * - `supabaseAnonKey`  : kunci publik "anon" (dari env `VITE_SUPABASE_ANON_KEY`).
 * - `supabase`         : klien yang diekspor dan dipakai seluruh aplikasi.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Apakah aman menaruh kunci Supabase di frontend?"
 *    Aman untuk kunci `anon`: kunci ini memang dirancang publik. Yang berbahaya adalah kunci `service_role`, dan
 *    kunci itu TIDAK ada di file ini (hanya dipakai backend/worker). Yang melindungi data adalah RLS di Postgres,
 *    sehingga pengguna A tidak bisa membaca baris milik pengguna B walau memegang kunci anon yang sama.
 * 2. "Kenapa ada nilai cadangan setelah `??`?"
 *    Supaya aplikasi tetap bisa jalan bila variabel env belum diisi. `a ?? b` berarti "pakai a, kecuali a bernilai
 *    undefined atau null, maka pakai b". Alasan pastinya tidak tercatat di kode; kemungkinan untuk kemudahan
 *    development lokal. Catatan: ini membuat alamat proyek dan kunci anon ikut tertanam di hasil build.
 * 3. "Apa bedanya `import.meta.env` dengan `process.env`?"
 *    `import.meta.env` adalah cara Vite membaca variabel env saat build. Hanya variabel berawalan `VITE_` yang
 *    ikut dikirim ke browser. Variabel tanpa awalan itu (misalnya secret Edge Function) sengaja tidak terbaca di sini.
 */

// createClient = fungsi pabrik dari pustaka resmi @supabase/supabase-js. Ia mengembalikan objek klien yang
// membungkus REST API Postgres (PostgREST), Auth (GoTrue), Storage, Realtime, dan Edge Functions dalam satu objek.
import { createClient } from "@supabase/supabase-js";

/**
 * Alamat proyek Supabase.
 * Urutan: nilai env `VITE_SUPABASE_URL` bila ada; bila undefined/null, pakai alamat proyek yang tertanam di kode.
 * `import.meta.env` diisi oleh Vite saat build/dev server dari file `.env` (lihat `.env.example`).
 * Kalau diubah: seluruh frontend akan bicara ke proyek Supabase yang lain (data, akun, dan sesi login ikut berbeda).
 */
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL ??"https://dreexbadvlxufkrvvwrq.supabase.co";
/**
 * Kunci publik "anon" Supabase (peran `anon`, bukan `service_role`).
 * Sama seperti `supabaseUrl`: dibaca dari env `VITE_SUPABASE_ANON_KEY`, dengan nilai cadangan tertanam bila env kosong.
 * Kunci ini hanya mengidentifikasi proyek dan peran anonim; hak akses sebenarnya ditentukan RLS dan token login
 * pengguna (JWT) yang ditambahkan klien secara otomatis sesudah login.
 * Kalau diubah: kunci yang salah membuat semua permintaan ke Supabase ditolak (galat 401).
 */
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY ??"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRyZWV4YmFkdmx4dWZrcnZ2d3JxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzkwODM2ODQsImV4cCI6MjA5NDY1OTY4NH0.e37-d4E6fFSF2Bc-HeriJbG562Q9FqzhB4GciAtaVUE";

/**
 * Klien Supabase tunggal yang dipakai seluruh frontend.
 * Dengan opsi bawaan `createClient`, sesi login disimpan di localStorage browser dan token (JWT) diperbarui
 * otomatis, sehingga tiap permintaan berikutnya membawa identitas pengguna yang sedang login.
 * Contoh pemakaian (padanan SQL): `supabase.from("profiles").select("*")` setara `SELECT * FROM profiles`,
 * hanya baris yang lolos RLS yang kembali.
 * Kalau diubah: mengganti dua argumen ini memindahkan seluruh aplikasi ke proyek Supabase lain; mengganti nama
 * ekspor `supabase` memutus semua file yang meng-import-nya.
 */
export const supabase = createClient(supabaseUrl, supabaseAnonKey);

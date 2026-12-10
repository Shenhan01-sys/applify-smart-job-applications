-- ============================================
-- 1. LIHAT SEMUA TRIGGER DI auth.users
-- ============================================
-- Pemeriksaan 1 (hanya membaca): daftar trigger pada tabel auth.users beserta fungsi, waktu, dan peristiwanya.
SELECT -- query diagnosis, tidak mengubah data
  tgname AS trigger_name, -- nama trigger
  tgrelid::regclass AS table_name, -- tabel tempat trigger dipasang (regclass = nama tabel dari id internal)
  proname AS function_name, -- nama fungsi yang dijalankan trigger
  tgtype, -- tgtype: bitmask mentah yang diurai di dua CASE di bawah
  CASE -- CASE pertama: kapan trigger jalan
    WHEN tgtype & 2 > 0 THEN 'BEFORE' -- bit 2: sebelum kejadian
    WHEN tgtype & 64 > 0 THEN 'INSTEAD OF' -- bit 64: menggantikan kejadian (INSTEAD OF)
    ELSE 'AFTER' -- selain itu: sesudah kejadian
  END AS timing, -- nama kolom hasil timing
  CASE -- CASE kedua: kejadian apa yang memicu
    WHEN tgtype & 4 > 0 THEN 'INSERT' -- bit 4: INSERT
    WHEN tgtype & 8 > 0 THEN 'DELETE' -- bit 8: DELETE
    WHEN tgtype & 16 > 0 THEN 'UPDATE' -- bit 16: UPDATE
    ELSE 'UNKNOWN' -- selain itu: tidak dikenal
  END AS event -- nama kolom hasil event
FROM pg_trigger t -- pg_trigger = katalog sistem Postgres berisi semua trigger
JOIN pg_proc p ON t.tgfoid = p.oid -- digabung dengan pg_proc (katalog fungsi) lewat id fungsi
WHERE tgrelid = 'auth.users'::regclass -- hanya trigger milik tabel auth.users
  AND NOT tgisinternal; -- buang trigger internal milik sistem

-- ============================================
-- 2. LIHAT SOURCE CODE FUNCTION TRIGGER
-- ============================================
-- Ganti nama_function dengan nama function yang muncul di query #1
-- Contoh: SELECT pg_get_functiondef('public.handle_new_user'::regproc);
-- Atau jalankan ini untuk lihat semua function di schema public:
-- Pemeriksaan 2 (hanya membaca): isi kode fungsi trigger milik schema public.
SELECT -- query diagnosis, tidak mengubah data
  p.proname AS function_name, -- nama fungsi
  pg_get_functiondef(p.oid) AS function_source -- teks lengkap definisi fungsi (CREATE FUNCTION ...)
FROM pg_proc p -- pg_proc: katalog fungsi
JOIN pg_namespace n ON p.pronamespace = n.oid -- digabung dengan pg_namespace untuk mengetahui schema fungsi
WHERE n.nspname = 'public' -- hanya fungsi di schema public
  AND p.proname IN ( -- dan hanya yang namanya muncul di subquery trigger berikut
    SELECT proname -- subquery: nama fungsi yang dipakai trigger
    FROM pg_trigger t -- dari katalog trigger
    JOIN pg_proc p ON t.tgfoid = p.oid -- digabung dengan katalog fungsi
    WHERE tgrelid = 'auth.users'::regclass -- hanya trigger pada auth.users
  );

-- ============================================
-- 3. CEK TABEL profiles ADA ATAU TIDAK
-- ============================================
-- Pemeriksaan 3 (hanya membaca): kolom tabel profiles beserta tipenya.
SELECT -- query diagnosis
  table_name, -- nama tabel
  column_name, -- nama kolom
  data_type, -- tipe data kolom
  is_nullable -- apakah kolom boleh NULL
FROM information_schema.columns -- information_schema.columns = katalog standar SQL berisi semua kolom
WHERE table_schema = 'public' -- hanya schema public
  AND table_name = 'profiles' -- hanya tabel profiles
ORDER BY ordinal_position; -- urut sesuai posisi kolom dalam tabel

-- ============================================
-- 4. CEK RLS (ROW LEVEL SECURITY) DI profiles
-- ============================================
-- Pemeriksaan 4 (hanya membaca): apakah Row Level Security aktif pada profiles.
SELECT -- query diagnosis
  tablename, -- nama tabel
  rowsecurity -- rowsecurity true bila RLS aktif
FROM pg_tables -- pg_tables = katalog tabel
WHERE schemaname = 'public' AND tablename = 'profiles'; -- hanya tabel profiles di schema public

-- Cek RLS policies
-- Daftar kebijakan RLS pada profiles.
SELECT -- query diagnosis
  polname AS policy_name, -- nama kebijakan
  polcmd AS command, -- perintah yang diatur (SELECT, INSERT, dst. dalam kode huruf)
  polpermissive AS permissive, -- permissive atau restrictive
  polroles::regtype[] AS roles, -- peran (role) yang terkena
  polqual::text AS using_expression, -- ekspresi USING: baris mana yang boleh dilihat atau diubah
  polwithcheck::text AS with_check_expression -- ekspresi WITH CHECK: nilai apa yang boleh ditulis
FROM pg_policy -- pg_policy = katalog kebijakan RLS
WHERE polrelid = 'public.profiles'::regclass; -- hanya kebijakan milik tabel profiles

-- ============================================
-- 5. SOLUSI: DROP TRIGGER YANG ERROR (JIKA PERLU)
-- ============================================
-- Uncomment baris di bawah ini kalau mau hapus trigger:
-- DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
-- DROP FUNCTION IF EXISTS public.handle_new_user();

-- ============================================
-- 6. SOLUSI: BUAT TRIGGER BARU YANG BENAR
-- ============================================
-- Uncomment dan jalankan ini kalau mau buat ulang trigger:
/*
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, email, created_at)
  VALUES (
    NEW.id, 
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', ''),
    NEW.email,
    NOW()
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Log error tapi jangan block auth
  RAISE LOG 'Error creating profile: %', SQLERRM;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
*/

-- ============================================
-- 7. SOLUSI ALTERNATIF: DISABLE RLS SEMENTARA
-- ============================================
-- Kalau RLS yang ngeblock, uncomment ini:
-- ALTER TABLE public.profiles DISABLE ROW LEVEL SECURITY;

/**
 * src/routes/admin.waitinglist.tsx : halaman ADMIN daftar tunggu (URL: /admin/waitinglist). Hanya pengguna yang kolom
 * `profiles.is_admin`-nya true yang melihat data pendaftar akses awal: ringkasan angka (total, 24 jam, 7 hari, kampus
 * teratas), rincian status kerja, pencarian dan saringan, tabel dengan halaman, dan ekspor CSV.
 *
 * ROUTING BERBASIS FILE
 * Nama file `admin.waitinglist.tsx` di src/routes menjadi URL `/admin/waitinglist` (titik di nama file = garis miring
 * di URL; daftar rute dibuat generator ke src/routeTree.gen.ts). `beforeLoad` mengalihkan ke /login bila tidak ada sesi.
 *
 * KEAMANAN (cek peran dua lapis)
 * Lapisan 1 (tampilan, file ini): sesudah login, aplikasi membaca `is_admin` dari `profiles` milik pengguna. Tanpa konfirmasi
 * admin, data pendaftar tidak pernah diminta dan layar 403 ditampilkan. Tidak ada daftar email admin di kode klien.
 * Lapisan 2 (yang sebenarnya melindungi data): kebijakan RLS di database (policy baca waitinglist untuk admin, lihat
 * database/schema.sql dan database/migrations/DRAFT_2026-11-26_rls_waitinglist_application_logs.sql). Pengecekan di browser
 * hanya mengatur apa yang digambar; browser bisa dimodifikasi, RLS tidak.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil dari: tidak ada tautan menu publik (diakses langsung lewat URL oleh admin). Membaca tabel `waitinglist`
 * yang diisi oleh src/routes/waitinglist.tsx. Memanggil: klien Supabase, `useAuth` (src/contexts/AuthContext.tsx), dan
 * `csvCell` (src/lib/csvSafe.ts) untuk ekspor CSV yang aman dari injeksi rumus Excel.
 * Dites oleh tests/adminWaitinglistGate.test.ts (membaca file ini sebagai teks), tests/csvSafe.test.ts, tests/loginOnboarding.test.ts.
 *
 * ANALOGI LARAVEL
 * Seperti halaman admin yang dilindungi middleware `can:admin` dan Gate/Policy. Bedanya, di sini pagar pasti ada di database
 * (RLS), sedangkan pengecekan di halaman hanya UX. `Waitinglist::latest()->get()` ~ kueri load().
 *
 * DAFTAR ISI
 *   - isMockMode, AdminState, WaitinglistEntry, PAGE_SIZE, Route : konstanta, tipe, dan rute.
 *   - AdminWaitinglistPage : komponen halaman (cek peran, load, stats, filtered, paginasi, exportCSV).
 *   - StatCard : kartu angka ringkasan.
 *   - formatDateTime : format tanggal dan jam Indonesia.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Bagaimana halaman ini mencegah pengguna biasa melihat data pendaftar?
 *   J: Dua lapis: halaman tidak meminta data sebelum peran admin terkonfirmasi, dan RLS database menolak SELECT bagi
 *      bukan admin sekalipun memanggil API langsung.
 *   T: Kenapa ekspor CSV memakai `csvCell`?
 *   J: Isian formulir bersifat publik. Nilai seperti sel berawalan tanda sama dengan bisa dijalankan sebagai rumus oleh Excel
 *      (CSV injection). `csvCell` menetralkannya.
 *   T: Kenapa ada `"﻿"` di awal CSV?
 *   J: Itu BOM (penanda UTF-8) agar Excel membaca karakter non-ASCII dengan benar.
 */

// createFileRoute = rute berbasis file; redirect = mengalihkan halaman; Link = tautan internal tanpa muat ulang.
import { createFileRoute, redirect, Link } from "@tanstack/react-router";
// Hook React: useEffect = kode sesudah render dan saat dependensi berubah; useMemo = menyimpan hasil hitungan agar tidak
// diulang bila masukan sama; useState = variabel yang bila berubah menggambar ulang layar.
import { useEffect, useMemo, useState } from "react";
// Ikon dari pustaka lucide-react.
import {
  // Ikon unduh, segarkan, cari, saring, pengguna, kalender, dan grafik.
  Download, RefreshCw, Search, Filter, Users, Calendar, TrendingUp,
  // Ikon spinner, perisai, topi wisuda, dan panah halaman.
  Loader2, ShieldCheck, ShieldOff, GraduationCap, ChevronLeft, ChevronRight,
  // Ikon bintang, surat, silang, dan tautan luar.
  Sparkles, Mail, X, ExternalLink,
// Semuanya dari pustaka lucide-react.
} from "lucide-react";
// Klien Supabase bersama.
import { supabase } from "@/lib/supabase";
// useAuth = sesi login saat ini: `user` dan `loading` (menunggu sesi dibaca).
import { useAuth } from "@/contexts/AuthContext";
// csvCell = menetralkan sel CSV dari awalan rumus dan memberi tanda kutip bila perlu (src/lib/csvSafe.ts).
import { csvCell } from "@/lib/csvSafe";
// toast dari pustaka sonner = notifikasi kecil di pojok layar.
import { toast } from "sonner";

// isMockMode : true bila build memakai data demo (VITE_MOCK_MODE="true"). Di mode demo halaman ini selalu ditolak (tidak ada database).
const isMockMode = () => import.meta.env.VITE_MOCK_MODE === "true";

// AdminState (di bawah): tiga keadaan cek peran: "checking" (menunggu), "admin" (lolos), "forbidden" (ditolak).
// Akses admin dibaca dari kolom profiles.is_admin milik pengguna yang sedang login (lihat SQL audit 43).
// Tidak ada daftar email di kode klien. Selama cek belum lulus, data waitinglist tidak diminta sama sekali.
type AdminState = "checking" | "admin" | "forbidden";

// WaitinglistEntry : bentuk satu baris tabel `waitinglist` seperti yang dibaca halaman.
interface WaitinglistEntry {
  // Kunci utama baris di tabel waitinglist.
  id: string;
  // Nama lengkap pendaftar.
  full_name: string;
  // Asal universitas atau kampus pendaftar.
  university: string;
  // Usia pendaftar (angka).
  age: number;
  // Jurusan atau program studi.
  major: string;
  // Status kerja pendaftar; dipakai untuk rincian dan saringan di halaman ini.
  work_status: string;
  // Pekerjaan yang diincar pendaftar.
  job_goal: string;
  // Lokasi kerja yang diincar pendaftar.
  location_goal: string;
  // Email pendaftar; null bila tidak diisi.
  email: string | null;
  // ID pengguna terkait (kemungkinan akun Supabase Auth); null bila pendaftar belum punya akun.
  user_id: string | null;
  // String User-Agent peramban saat mendaftar; null bila tidak tercatat.
  user_agent: string | null;
  // Sumber rujukan (referrer) pendaftaran; null bila tidak ada.
  referrer: string | null;
  // Waktu pendaftaran dalam teks ISO 8601.
  created_at: string;
}

// PAGE_SIZE : jumlah baris per halaman tabel (25).
const PAGE_SIZE = 25;

/**
 * Route : rute `/admin/waitinglist`. `beforeLoad` mengalihkan ke /login bila tidak ada sesi (kecuali mode demo); `head`
 * mengatur judul tab; `component` = AdminWaitinglistPage. Pengecekan peran admin dilakukan di komponen, bukan di sini.
 */
export const Route = createFileRoute("/admin/waitinglist")({
  // `beforeLoad` jalan sebelum halaman digambar (mirip middleware auth Laravel); `async` karena menunggu pembacaan sesi.
  beforeLoad: async () => {
    // Mode demo: lewati pemeriksaan sesi.
    if (isMockMode()) return;
    // Baca sesi login tersimpan; destructuring bersarang mengambil `data.session`.
    const { data: { session } } = await supabase.auth.getSession();
    // Belum login: lempar pengalihan ke /login (router menangkap lemparan ini sebagai perintah pindah halaman).
    if (!session) throw redirect({ to: "/login" });
  },
  // Judul tab peramban untuk halaman ini.
  head: () => ({ meta: [{ title: "Admin · Waitinglist — Applify" }] }),
  // Komponen yang digambar bila `beforeLoad` lolos.
  component: AdminWaitinglistPage,
});

/**
 * AdminWaitinglistPage : komponen halaman admin daftar tunggu.
 *
 * Tanpa props. State: adminState (checking, admin, forbidden), rows (semua baris), loading dan refreshing, query (teks
 * pencarian), statusFilter (saringan status kerja), page (halaman tabel, mulai 0).
 * Alur: (1) menunggu sesi dibaca; (2) membaca `is_admin`; (3) bila admin, `load()` membaca semua pendaftar; (4) `stats`,
 * `filtered`, dan `pageRows` dihitung dari `rows`; (5) tombol Export membuat file CSV dari baris yang sudah tersaring.
 * Efek samping : membaca tabel `profiles` dan `waitinglist`, mengunduh file CSV, toast.
 * Kalau diubah: menjalankan `load()` tanpa menunggu status admin membuat kueri data pendaftar jalan untuk semua pengunjung
 * (RLS tetap menolak, tetapi layar akan menampilkan galat).
 */
function AdminWaitinglistPage() {
  // Pengguna login saat ini dan penanda "AuthProvider masih membaca sesi".
  const { user, loading: authLoading } = useAuth();
  // Hasil cek peran: "checking" (menunggu), "admin" (lolos), atau "forbidden" (ditolak).
  const [adminState, setAdminState] = useState<AdminState>("checking");
  // Seluruh baris waitinglist yang sudah dibaca; awalnya larik kosong.
  const [rows, setRows] = useState<WaitinglistEntry[]>([]);
  // `loading` benar = data tabel belum selesai dimuat (menampilkan pemutar).
  const [loading, setLoading] = useState(true);
  // `refreshing` benar = tombol Refresh sedang memuat ulang (ikonnya berputar).
  const [refreshing, setRefreshing] = useState(false);
  // Teks kotak pencarian.
  const [query, setQuery] = useState("");
  // Nilai saringan status kerja; "all" = tanpa saringan.
  const [statusFilter, setStatusFilter] = useState<string>("all");
  // Nomor halaman tabel aktif, dimulai dari 0.
  const [page, setPage] = useState(0);

    // load : membaca seluruh pendaftar. Padanan SQL: SELECT * FROM waitinglist ORDER BY created_at DESC. Galat ditampilkan lewat
    // toast; sukses mengisi `rows`. `refreshing` membuat tombol Refresh berputar.
  const load = async () => {
    // Nyalakan penanda muat ulang supaya ikon Refresh berputar.
    setRefreshing(true);
    // Kueri supabase-js ke tabel waitinglist; `await` menunggu respons.
    // Padanan Eloquent: `Waitinglist::orderByDesc('created_at')->get()`. Kalau diubah: `ascending: true` menampilkan pendaftar terlama dulu; tanpa `.order` urutan tidak dijamin. Kueri ini hanya dijalankan sesudah efek cek peran di bawah mengonfirmasi admin, tetapi perlindungan data yang sebenarnya harus ada di kebijakan RLS server (kebijakannya tidak diperiksa di file ini).
    // SQL: SELECT * FROM waitinglist ORDER BY created_at DESC;
    // Eloquent: Waitinglist::latest()->get();
    // Cara lain yang hasilnya sama: .select("*").order(...) lewat endpoint backend. Siapa yang boleh membaca semua baris ditentukan RLS di database, bukan oleh baris kode ini.
    const { data, error } = await supabase
      // Tabel yang dibaca: waitinglist.
      .from("waitinglist")
      // Ambil semua kolom (SELECT *).
      .select("*")
      // Urutkan dari pendaftar terbaru (ORDER BY created_at DESC).
      .order("created_at", { ascending: false });
    // Ada galat dari Supabase (misalnya ditolak RLS atau jaringan putus).
    if (error) {
      // Tampilkan toast galat berisi rincian dari server.
      toast.error("Daftar tunggu belum bisa dimuat. Muat ulang halaman, lalu coba lagi. Rincian: " + error.message);
    // Tidak ada galat:
    } else {
      // Sukses: isi `rows`; `?? []` memakai larik kosong bila `data` null.
      setRows((data as WaitinglistEntry[]) ?? []);
    }
    // Tandai pemuatan awal selesai (pemutar penuh hilang).
    setLoading(false);
    // Matikan penanda muat ulang (ikon Refresh berhenti berputar).
    setRefreshing(false);
  };

    // Efek cek peran. Berjalan lagi bila `user` atau `authLoading` berubah. Padanan SQL: SELECT is_admin FROM profiles WHERE id = :user.id LIMIT 1
    // (`maybeSingle` = nol atau satu baris, tidak melempar galat bila kosong). Ada tiga hasil: tidak login atau mode demo -> forbidden;
    // galat atau bukan admin -> forbidden; admin -> status admin. Variabel `cancelled` mencegah hasil terlambat dipakai bila efek sudah dibersihkan.
  // Cek peran dulu. Tanpa konfirmasi is_admin === true, kueri waitinglist tidak pernah dijalankan.
  useEffect(() => {
    // Tunggu sampai AuthProvider selesai membaca sesi; sebelum itu `user` belum bisa dipercaya.
    if (authLoading) return;
    // Mode demo atau belum login: tidak mungkin admin.
    if (isMockMode() || !user) {
      setAdminState("forbidden");
      // Berhenti; kueri profil tidak dijalankan.
      return;
    }
    // Bendera pembatalan: bila efek sudah dibersihkan (pengguna berganti atau halaman ditutup), hasil kueri yang telat diabaikan.
    let cancelled = false;
    // Fungsi async yang langsung dipanggil (IIFE): fungsi efek React tidak boleh `async`, jadi `await` ditaruh di dalam pembungkus ini.
    (async () => {
      // Kueri ke tabel profiles untuk membaca bendera admin pengguna ini.
      // Padanan Eloquent: `Profile::where('id', $user->id)->value('is_admin')`. Cara lain yang hasilnya sama untuk nilai boolean: `!data?.is_admin` pada syarat di bawah. Kalau diubah: pemeriksaan ini di klien hanya mengatur tampilan; siapa pun yang memanggil API langsung tidak melewatinya, jadi data tetap dilindungi oleh RLS di server.
      // SQL: SELECT is_admin FROM profiles WHERE id = :uid LIMIT 1;
      // Eloquent: abort_unless(auth()->user()->is_admin, 403); (di Laravel biasanya jadi middleware atau Gate)
      // Kalau pemeriksaan ini dihapus, tampilan admin terbuka bagi semua pengguna login; data tetap hanya sebanyak yang diizinkan RLS.
      const { data, error } = await supabase
        // Tabel yang dibaca: profiles.
        // tabel profil
        .from("profiles")
        .select("is_admin")
        .eq("id", user.id)
        // `maybeSingle` = nol atau satu baris; tidak melempar galat bila baris tidak ada.
        .maybeSingle();
      // Efek sudah dibersihkan: abaikan hasil.
      if (cancelled) return;
      // Galat atau `is_admin` bukan persis `true` (null dan false juga ditolak); `?.` aman bila `data` null.
      if (error || data?.is_admin !== true) {
        setAdminState("forbidden");
        // Berhenti; data waitinglist tidak pernah diminta.
        return;
      }
      // Lolos cek: tandai admin sehingga efek berikutnya memuat data.
      // Lolos: tandai sebagai admin.
      setAdminState("admin");
    })();
    // Fungsi pembersih: React menjalankannya saat efek dijalankan ulang atau komponen dilepas.
    return () => {
      // Tandai efek dibatalkan supaya hasil kueri yang telat tidak mengubah state.
      // Pembersih: abaikan jawaban bila komponen sudah dilepas.
      cancelled = true;
    };
  // Dependensi [user, authLoading]: periksa ulang setelah sesi selesai dimuat atau pengguna berganti.
  }, [user, authLoading]);

    // Efek memuat data: hanya jalan bila status sudah admin (array dependensi [adminState]); tanpa itu tidak ada kueri data.
  useEffect(() => {
    // Selama belum terkonfirmasi admin, jangan baca waitinglist.
    if (adminState !== "admin") return;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminState]);

    // stats : ringkasan angka, dihitung ulang hanya bila `rows` berubah (useMemo). `reduce` membuat peta hitungan per status kerja
    // dan per kampus; kampus diurutkan menurun lalu dipotong 5 teratas. "24 jam" dan "7 hari" membandingkan `created_at` dengan waktu sekarang.
  // Stats
  const stats = useMemo(() => {
    // Waktu sekarang dalam milidetik.
    const now = Date.now();
    // Satu hari dalam milidetik.
    const day = 24 * 60 * 60 * 1000;
    // Jumlah seluruh pendaftar.
    const total = rows.length;
    // Pendaftar dalam 24 jam terakhir: selisih waktu kurang dari satu hari.
    const last24h = rows.filter((r) => now - new Date(r.created_at).getTime() < day).length;
    // Pendaftar dalam 7 hari terakhir.
    const last7d = rows.filter((r) => now - new Date(r.created_at).getTime() < 7 * day).length;
    // Hitung pendaftar per status kerja (seperti GROUP BY work_status + COUNT); `reduce` memulai dari objek kosong `{}` sebagai akumulator.
    const byStatus = rows.reduce<Record<string, number>>((acc, r) => {
      // Tambah satu pada hitungan status ini; `|| 0` dipakai bila status belum pernah muncul.
      // Tambah hitungan untuk status kerja ini. Setara SQL: SELECT work_status, COUNT(*) FROM waitinglist GROUP BY work_status; tetapi dihitung di browser.
      acc[r.work_status] = (acc[r.work_status] || 0) + 1;
      // Kembalikan akumulator untuk iterasi berikutnya.
      return acc;
    // reduce berjalan dari objek kosong {} dan mengisinya baris demi baris. Cara lain: perulangan for biasa.
    }, {});
    // Hitung pendaftar per kampus dengan cara yang sama.
    const byUniversity = rows.reduce<Record<string, number>>((acc, r) => {
      // Kampus kosong dihitung sebagai "Tidak diisi".
      const key = r.university || "Tidak diisi";
      // Tambah satu pada hitungan kampus ini.
      acc[key] = (acc[key] || 0) + 1;
      // Kembalikan akumulator.
      return acc;
    // Sama, untuk universitas.
    }, {});
    // Ubah objek hitungan menjadi larik pasangan [kampus, jumlah].
    const topUniversities = Object.entries(byUniversity)
      // Urutkan dari jumlah terbesar ke terkecil.
      .sort((a, b) => b[1] - a[1])
      // Ambil lima teratas.
      .slice(0, 5);
    // Hasil ringkasan yang dipakai kartu statistik.
    return { total, last24h, last7d, byStatus, topUniversities };
  // useMemo: statistik hanya dihitung ulang bila rows berubah.
  }, [rows]);

    // filtered : baris yang lolos saringan status kerja dan pencarian (huruf kecil, mencari di nama, kampus, prodi, tujuan, lokasi, email).
    // `(r.email ?? "")` mengganti email kosong dengan teks kosong agar `.includes` tidak error.
  // Filtered rows
  const filtered = useMemo(() => {
    // Kata kunci pencarian: spasi di ujung dibuang dan dijadikan huruf kecil.
    const q = query.trim().toLowerCase();
    // Saring baris satu per satu.
    return rows.filter((r) => {
      // Bila saringan status aktif dan status baris berbeda, baris dibuang.
      if (statusFilter !== "all" && r.work_status !== statusFilter) return false;
      // Tanpa kata kunci pencarian, semua baris yang lolos saringan status ikut.
      if (!q) return true;
      // Baris lolos bila kata kunci muncul di salah satu kolom di bawah (operator `||` berhenti di kecocokan pertama).
      return (
        // Cocok bila kata cari ada di salah satu kolom. Setara ->where('full_name','like',"%q%")->orWhere(...) di Laravel, tetapi disaring di browser.
        r.full_name.toLowerCase().includes(q) ||
        // universitas
        r.university.toLowerCase().includes(q) ||
        // jurusan
        r.major.toLowerCase().includes(q) ||
        // pekerjaan yang diincar
        r.job_goal.toLowerCase().includes(q) ||
        // lokasi
        r.location_goal.toLowerCase().includes(q) ||
        // email (diberi teks kosong bila null)
        (r.email ?? "").toLowerCase().includes(q)
      );
    });
  // Dependensi [rows, query, statusFilter]: saring ulang bila data, kata cari, atau saringan berubah. Kalau array dikosongkan, hasil saring tidak pernah diperbarui.
  }, [rows, query, statusFilter]);

    // Paginasi: `totalPages` minimal 1; `pageRows` = potongan baris untuk halaman aktif (`slice(page * 25, (page + 1) * 25)`).
  // Pagination
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  // Potongan baris untuk halaman aktif; `slice(awal, akhir)` mengambil dari indeks awal sampai sebelum indeks akhir.
  const pageRows = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

    // Setiap pencarian atau saringan berubah, kembali ke halaman pertama.
  useEffect(() => {
    // Kembali ke halaman pertama.
    // Kembali ke halaman pertama.
    setPage(0);
  // Dependensi [query, statusFilter]: setiap saringan berubah, halaman direset agar tidak menunjuk halaman kosong.
  }, [query, statusFilter]);

    // exportCSV : mengunduh baris yang sudah tersaring sebagai file CSV. Langkah: tolak bila kosong; susun baris judul dan baris data
    // (tiap sel lewat csvCell); gabung dengan baris baru; awali BOM; buat Blob dan alamat sementara (URL.createObjectURL); klik tautan
    // tak terlihat untuk mengunduh; lepaskan alamat sementara. Nama file memuat tanggal hari ini.
  // CSV export
  const exportCSV = () => {
    // Tolak ekspor bila tidak ada baris tersaring.
    if (filtered.length === 0) {
      // Beri tahu pengguna lewat toast.
      toast.error("Tidak ada data untuk diexport");
      // Berhenti tanpa membuat berkas.
      return;
    }
    // Daftar kolom yang diekspor; urutannya menjadi urutan kolom CSV.
    const headers = [
      // Nama kolom berkas CSV, sesuai nama kolom database.
      "created_at", "full_name", "university", "age", "major", "work_status",
      // Kolom lanjutan.
      "job_goal", "location_goal", "email", "user_id", "referrer",
    ];
    // csvCell menetralkan sel yang diawali = + - @ tab atau CR supaya isian publik tidak jadi rumus di Excel (BS-06).
    const lines = [
      // Baris pertama CSV: judul kolom dipisah koma.
      headers.join(","),
      // Baris data: satu baris CSV untuk tiap baris tersaring (bukan hanya halaman aktif).
      ...filtered.map((r) =>
        // Ambil nilai tiap kolom, netralkan lewat `csvCell`, gabung dengan koma.
        headers.map((h) => csvCell((r as any)[h])).join(",")
      ),
    ];
    // Gabung semua baris dengan pemisah baris baru.
    const csv = lines.join("\n");
    // Buat Blob (berkas dalam memori); awalan "﻿" (BOM) membantu Excel membaca teks sebagai UTF-8.
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    // Buat alamat sementara (blob:) yang menunjuk ke Blob itu.
    const url = URL.createObjectURL(blob);
    // Buat tautan <a> tak terlihat; tidak dipasang ke halaman.
    const a = document.createElement("a");
    // Arahkan tautan ke alamat sementara.
    a.href = url;
    // Nama berkas unduhan memuat tanggal hari ini (10 karakter pertama teks ISO, yaitu tahun-bulan-tanggal).
    a.download = `applify-waitinglist-${new Date().toISOString().slice(0, 10)}.csv`;
    // Klik tautan lewat kode sehingga peramban mengunduh berkas.
    a.click();
    // Lepaskan alamat sementara agar memori tidak bocor.
    URL.revokeObjectURL(url);
    // Toast sukses berisi jumlah baris yang diekspor.
    toast.success(`Berhasil export ${filtered.length} baris`);
  };

    // Layar 1: menunggu cek peran. Tidak ada data pendaftar di layar ini.
  if (adminState === "checking") {
    // Tampilan pemutar penuh layar selama cek peran berjalan.
    return (
      // Pembungkus tengah layar; `role="status"` membuat pembaca layar membacakan perubahan teksnya.
      <div className="min-h-screen bg-[#F4F1E8] flex items-center justify-center" role="status" aria-live="polite">
        {/* Ikon pemutar yang berputar. */}
        <Loader2 className="h-8 w-8 animate-spin text-[#0A5BE0]" aria-hidden="true" />
        {/* Teks keterangan di samping pemutar. */}
        <span className="ml-3 text-muted-foreground">Memeriksa akses admin...</span>
      </div>
    );
  }

    // Layar 2: akses ditolak (403) bila bukan admin, tidak login, atau cek gagal.
  if (adminState === "forbidden") {
    // Tampilan penolakan akses untuk non-admin.
    return (
      // Pembungkus tengah layar.
      <div className="min-h-screen bg-[#F4F1E8] flex items-center justify-center px-4">
        {/* Kartu kaca berisi pesan penolakan. */}
        <div className="max-w-md w-full glass rounded-2xl p-8 text-center">
          {/* Lingkaran merah muda tempat ikon. */}
          <div className="mx-auto h-14 w-14 rounded-full bg-[#C0341A]/10 grid place-items-center">
            {/* Ikon perisai dicoret. */}
            <ShieldOff className="h-6 w-6 text-[#C0341A]" />
          </div>
          {/* Judul halaman penolakan: kode 403 dan teks "Akses Ditolak". */}
          <h1 className="mt-5 font-display text-2xl font-extrabold">403 — Akses Ditolak</h1>
          {/* Keterangan: email pengguna yang sedang login (atau "(belum login)") belum punya akses. */}
          <p className="mt-2 text-sm text-muted-foreground">
            {/* Memberi tahu akun mana yang ditolak. */}
            Email <span className="font-mono text-foreground">{user?.email ?? "(belum login)"}</span> belum
            punya akses ke admin panel. Hubungi super-admin untuk diinvite.
          </p>
          {/* Tautan kembali ke beranda. */}
          {/* to: Menuju beranda. */}
          {/* className: Kelas tampilan. */}
          <Link
            to="/"
            className="mt-5 inline-flex items-center gap-1.5 h-10 px-4 rounded-xl gradient-primary text-white text-sm font-semibold hover:opacity-90 transition"
          >
            {/* Teks tautan. */}
            Kembali ke Beranda
          </Link>
        </div>
      </div>
    );
  }

    // STRUKTUR TAMPILAN (JSX di bawah), hanya untuk admin: kepala halaman (logo, lencana Admin, tombol Refresh dan Export CSV);
    // judul; empat StatCard; rincian status kerja (klik satu baris untuk menyaring); kotak cari dan saringan; tabel pendaftar
    // per halaman; tombol halaman sebelumnya dan berikutnya.
  return (
    // Pembungkus halaman admin penuh.
    <div className="min-h-screen bg-[#F4F1E8]">
      {/* Kepala halaman yang menempel di atas (`sticky`) dengan latar buram. */}
      <header className="sticky top-0 z-30 backdrop-blur-md bg-[#F4F1E8]/85 border-b border-[color:var(--border)]">
        {/* Baris isi kepala: kiri logo, kanan tombol aksi. */}
        <div className="max-w-7xl mx-auto px-4 md:px-8 h-16 flex items-center justify-between">
          {/* Kelompok kiri: logo dan lencana Admin. */}
          <div className="flex items-center gap-3">
            {/* Logo Applify yang menautkan ke beranda. */}
            <Link to="/" className="flex items-center gap-2">
              {/* Kotak logo huruf "A". */}
              <div className="grid h-9 w-9 place-items-center rounded-lg gradient-primary text-white font-bold">A</div>
              {/* Nama aplikasi. */}
              <span className="text-lg font-bold">Applify</span>
            </Link>
            {/* Lencana "Admin" (tersembunyi di layar sangat kecil lewat kelas `hidden sm:inline-flex`). */}
            <span className="hidden sm:inline-flex items-center gap-1.5 h-6 px-2 rounded-full bg-[#16150F] text-[#D2F801] text-xs font-bold uppercase tracking-wider">
              {/* Lencana admin. */}
              <ShieldCheck className="h-3 w-3" /> Admin
            </span>
          </div>
          {/* Kelompok kanan: tombol Refresh dan Export CSV. */}
          <div className="flex items-center gap-2">
            {/* Tombol Refresh: memanggil `load` untuk membaca ulang waitinglist; dinonaktifkan selama memuat. */}
            {/* onClick: Klik memuat ulang data. */}
            {/* disabled: Mati selagi memuat. */}
            {/* className: Kelas tampilan. */}
            <button
              onClick={load}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border-2 border-[color:var(--border)] bg-white text-sm font-semibold hover:bg-black/[3%] transition disabled:opacity-60"
            >
              {/* Ikon berputar selama `refreshing`. */}
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              {/* Teks "Refresh" hanya tampil di layar sedang ke atas. */}
              <span className="hidden sm:inline">Refresh</span>
            </button>
            {/* Tombol Export CSV: memanggil `exportCSV`; dinonaktifkan bila tidak ada baris tersaring. */}
            {/* onClick: Klik mengunduh CSV dari baris yang sedang tersaring. */}
            {/* disabled: Mati bila tidak ada baris. */}
            {/* className: Kelas tampilan. */}
            <button
              onClick={exportCSV}
              disabled={filtered.length === 0}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl gradient-primary text-white text-sm font-semibold hover:opacity-90 transition disabled:opacity-60"
            >
              {/* Ikon unduh. */}
              <Download className="h-3.5 w-3.5" />
              {/* Teks panjang untuk layar sedang ke atas. */}
              <span className="hidden sm:inline">Export CSV</span>
              {/* Teks pendek "CSV" untuk layar kecil. */}
              <span className="sm:hidden">CSV</span>
            </button>
          </div>
        </div>
      </header>

      {/* Area isi utama halaman. */}
      <main className="max-w-7xl mx-auto px-4 md:px-8 py-8">
        {/* Title */}
        <div className="mb-6">
          {/* Label kecil di atas judul. */}
          <p className="text-xs uppercase tracking-[0.22em] text-[#0A5BE0] font-bold">Waitinglist</p>
          {/* Judul halaman. */}
          <h1 className="mt-1 font-display text-2xl md:text-3xl font-extrabold tracking-tight">
            {/* Judul halaman. */}
            Early Access <span className="text-gradient-primary">Pendaftar.</span>
          </h1>
          {/* Kalimat penjelasan halaman. */}
          <p className="mt-1 text-sm text-muted-foreground">
            {/* Keterangan. */}
            Daftar calon pengguna yang isi waitinglist Applify.
          </p>
        </div>

        {/* Stats cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
          {/* Kartu statistik: total pendaftar. */}
          <StatCard icon={Users} label="Total" value={stats.total} accent="#0A5BE0" />
          {/* Kartu statistik: pendaftar 24 jam terakhir. */}
          <StatCard icon={Sparkles} label="24 jam" value={stats.last24h} accent="#D2F801" />
          {/* Kartu statistik: pendaftar 7 hari terakhir. */}
          <StatCard icon={Calendar} label="7 hari" value={stats.last7d} accent="#1C9656" />
          {/* Kartu statistik: kampus teratas (angka = jumlah pendaftar, keterangan = nama kampus; "—" bila kosong). */}
          {/* icon: Ikon kartu. */}
          {/* label: Judul kartu. */}
          {/* value: Jumlah pendaftar dari kampus terbanyak. */}
          {/* sub: Nama kampusnya. */}
          {/* accent: Warna kartu. */}
          <StatCard
            icon={TrendingUp}
            label="Top kampus"
            value={stats.topUniversities[0]?.[1] ?? 0}
            sub={stats.topUniversities[0]?.[0] ?? "—"}
            accent="#D9741A"
          />
        </div>

        {/* Work status breakdown */}
        {Object.keys(stats.byStatus).length > 0 && (
          // Kartu rincian status kerja.
          <div className="glass rounded-2xl p-5 mb-6">
            {/* Judul kartu rincian. */}
            <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground font-bold mb-3">
              {/* Judul rincian. */}
              Breakdown Status Kerja
            </p>
            {/* Daftar baris rincian. */}
            <div className="space-y-2">
              {/* Urutkan status dari yang terbanyak lalu gambar satu baris per status. */}
              {Object.entries(stats.byStatus)
                // Urutkan dari jumlah terbanyak.
                .sort((a, b) => b[1] - a[1])
                // Satu baris per status.
                .map(([status, count]) => {
                  // Persentase status terhadap total (0 bila total 0 agar tidak membagi dengan nol).
                  const pct = stats.total > 0 ? (count / stats.total) * 100 : 0;
                  // Setiap baris berupa tombol: klik menyaring tabel menurut status itu, klik lagi membatalkan.
                  return (
                    // Tombol baris status; `key` = penanda unik elemen daftar untuk React.
                    // key unik.
                    // onClick: Klik menyaring menurut status ini; klik lagi membatalkan.
                    // className: Awal kelas tampilan.
                    <button
                      key={status}
                      onClick={() => setStatusFilter(statusFilter === status ? "all" : status)}
                      className={`block w-full text-left rounded-lg p-2 -mx-2 transition ${
                        // Disorot bila sedang dipilih.
                        statusFilter === status ? "bg-[#0A5BE0]/[6%]" : "hover:bg-black/[3%]"
                      // Akhir template string.
                      }`}
                    >
                      {/* Baris nama status dan angka. */}
                      <div className="flex items-center justify-between text-sm mb-1">
                        {/* Nama status. */}
                        <span className="font-semibold">{status}</span>
                        {/* Jumlah dan persentase. */}
                        <span className="text-muted-foreground">
                          {/* toFixed(0) membulatkan tanpa koma. */}
                          {count} · {pct.toFixed(0)}%
                        </span>
                      </div>
                      {/* Latar batang persentase. */}
                      <div className="h-1.5 rounded-full bg-black/[8%] overflow-hidden">
                        {/* Isi batang persentase. */}
                        {/* className: Kelas tampilan. */}
                        {/* style: Lebar sesuai persentase. */}
                        <div
                          className="h-full gradient-primary transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
            </div>
            {/* Tombol reset hanya muncul bila ada saringan status aktif. */}
            {statusFilter !== "all" && (
              // Tombol "Reset filter".
              // onClick: Klik mengembalikan saringan ke semua.
              // className: Kelas tampilan.
              <button
                onClick={() => setStatusFilter("all")}
                className="mt-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              >
                {/* Ikon dan teks. */}
                <X className="h-3 w-3" /> Reset filter
              </button>
            )}
          </div>
        )}

        {/* Filter bar */}
        <div className="glass rounded-2xl p-3 mb-4 flex flex-col sm:flex-row gap-2">
          {/* Kolom kotak pencarian. */}
          <div className="relative flex-1">
            {/* Ikon kaca pembesar di kiri kotak. */}
            <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            {/* Kotak pencarian terkontrol: nilainya dari state `query`. */}
            {/* value: Isi kotak mengikuti state query. */}
            {/* onChange: Simpan ketikan; tabel langsung tersaring. */}
            {/* placeholder: Teks contoh. */}
            {/* className: Kelas tampilan. */}
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari nama, email, universitas, prodi, job goal…"
              className="w-full h-10 pl-10 pr-3 rounded-lg border-2 border-[color:var(--border)] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/30 focus:border-[#0A5BE0]"
            />
            {/* Tombol hapus teks pencarian, tampil hanya bila kotak terisi. */}
            {query && (
              // Tombol bersihkan.
              // onClick: Klik mengosongkan pencarian.
              // className: Kelas tampilan.
              <button
                onClick={() => setQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 h-7 w-7 rounded grid place-items-center text-muted-foreground hover:bg-black/[5%]"
              >
                {/* Ikon silang. */}
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {/* Kolom pilihan saringan status. */}
          <div className="relative sm:w-56">
            {/* Ikon corong di kiri pilihan. */}
            <Filter className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            {/* Menu pilihan status; nilainya mengikuti state `statusFilter`. */}
            {/* value: Pilihan saringan dari state. */}
            {/* onChange: Simpan pilihan. */}
            {/* className: Kelas tampilan. */}
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full h-10 pl-10 pr-3 rounded-lg border-2 border-[color:var(--border)] bg-white text-sm appearance-none focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/30 focus:border-[#0A5BE0]"
            >
              {/* Pilihan bawaan: tanpa saringan. */}
              <option value="all">Semua status</option>
              {/* Satu pilihan untuk tiap status yang ada, diurutkan abjad. */}
              {Object.keys(stats.byStatus).sort().map((s) => (
                // Opsi status.
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Table */}
        {loading ? (
          // Keadaan memuat: kartu dengan pemutar.
          <div className="glass rounded-2xl p-12 flex flex-col items-center gap-3">
            {/* Ikon pemutar. */}
            <Loader2 className="h-8 w-8 animate-spin text-[#0A5BE0]" />
            {/* Teks "Memuat data". */}
            <p className="text-sm text-muted-foreground font-mono uppercase tracking-widest text-xs">
              {/* Teks memuat. */}
              Memuat data…
            </p>
          </div>
        // Bila hasil saring kosong:
        ) : filtered.length === 0 ? (
          // Keadaan kosong: tidak ada baris yang cocok.
          <div className="glass rounded-2xl p-12 text-center">
            {/* Lingkaran tempat ikon. */}
            <div className="mx-auto h-12 w-12 rounded-full bg-black/[5%] grid place-items-center">
              {/* Ikon pengguna. */}
              <Users className="h-5 w-5 text-muted-foreground" />
            </div>
            {/* Judul keadaan kosong. */}
            <h3 className="mt-3 font-display text-lg font-bold">Belum ada data</h3>
            {/* Kalimat keadaan kosong. */}
            <p className="mt-1 text-sm text-muted-foreground">
              {/* Pesan berbeda: bila ada saringan atau pencarian aktif, sarankan reset; bila tidak, memang belum ada pendaftar. */}
              {/* Saran berbeda tergantung sedang menyaring atau tidak. */}
              {query || statusFilter !== "all"
                // Sedang menyaring.
                ? "Coba reset filter di atas."
                // Memang belum ada data.
                : "Belum ada yang submit waitinglist Applify."}
            </p>
          </div>
        // Bila ada data: tampilkan tabel.
        ) : (
          // Keadaan ada data: kartu berisi tabel.
          <div className="glass rounded-2xl overflow-hidden">
            {/* Pembungkus yang bisa digulir mendatar di layar sempit. */}
            <div className="overflow-x-auto">
              {/* Tabel data pendaftar. */}
              <table className="w-full text-sm">
                {/* Kepala tabel. */}
                <thead className="bg-black/[3%] text-xs uppercase tracking-wider text-muted-foreground">
                  {/* Satu baris judul kolom. */}
                  <tr>
                    {/* Kolom waktu pendaftaran. */}
                    <th className="text-left font-semibold px-4 py-3">Waktu</th>
                    {/* Kolom nama. */}
                    <th className="text-left font-semibold px-4 py-3">Nama</th>
                    {/* Kolom asal kampus (disembunyikan di bawah lebar `md`). */}
                    <th className="text-left font-semibold px-4 py-3 hidden md:table-cell">Asal</th>
                    {/* Kolom program studi (disembunyikan di bawah lebar `lg`). */}
                    <th className="text-left font-semibold px-4 py-3 hidden lg:table-cell">Prodi</th>
                    {/* Kolom status kerja (disembunyikan di bawah lebar `lg`). */}
                    <th className="text-left font-semibold px-4 py-3 hidden lg:table-cell">Status</th>
                    {/* Kolom pekerjaan yang diincar (disembunyikan di bawah lebar `xl`). */}
                    <th className="text-left font-semibold px-4 py-3 hidden xl:table-cell">Job Goal</th>
                    {/* Kolom lokasi yang diincar (disembunyikan di bawah lebar `xl`). */}
                    <th className="text-left font-semibold px-4 py-3 hidden xl:table-cell">Lokasi Goal</th>
                    {/* Kolom email. */}
                    <th className="text-left font-semibold px-4 py-3">Email</th>
                  </tr>
                </thead>
                {/* Badan tabel. */}
                <tbody>
                  {/* Satu baris tabel untuk tiap baris data pada halaman aktif. */}
                  {pageRows.map((r, i) => (
                    // Baris data; `key` berasal dari `id` baris; warna belang-belang menurut urutan genap/ganjil.
                    // key unik per baris.
                    // className: Kelas baris.
                    <tr
                      key={r.id}
                      className={`border-t border-[color:var(--border)] hover:bg-[#0A5BE0]/[3%] transition ${
                        // Warna selang-seling; % = sisa bagi.
                        i % 2 === 0 ? "bg-white" : "bg-[#FBF9F2]"
                      // Akhir template string.
                      }`}
                    >
                      {/* Sel waktu pendaftaran. */}
                      <td className="px-4 py-3 whitespace-nowrap text-xs text-muted-foreground font-mono">
                        {/* Waktu dalam format Indonesia singkat. */}
                        {formatDateTime(r.created_at)}
                      </td>
                      {/* Sel nama. */}
                      <td className="px-4 py-3">
                        {/* Nama lengkap. */}
                        <div className="font-semibold">{r.full_name}</div>
                        {/* Keterangan kampus dan usia, hanya tampil di layar kecil. */}
                        <div className="text-xs text-muted-foreground md:hidden">
                          {/* Universitas dan umur. */}
                          {r.university} · {r.age} th
                        </div>
                      </td>
                      {/* Sel asal kampus (layar sedang ke atas). */}
                      <td className="px-4 py-3 hidden md:table-cell">
                        {/* Nama kampus. */}
                        <div className="text-sm">{r.university}</div>
                        {/* Usia dalam tahun. */}
                        <div className="text-xs text-muted-foreground">{r.age} tahun</div>
                      </td>
                      {/* Sel program studi. */}
                      <td className="px-4 py-3 hidden lg:table-cell text-sm">{r.major}</td>
                      {/* Sel status kerja. */}
                      <td className="px-4 py-3 hidden lg:table-cell">
                        {/* Lencana status kerja. */}
                        <span className="inline-flex items-center h-6 px-2 rounded-full bg-[#0A5BE0]/10 text-[#0A5BE0] text-xs font-semibold">
                          {/* Status kerja. */}
                          {r.work_status}
                        </span>
                      </td>
                      {/* Sel pekerjaan yang diincar; dipotong dengan elipsis bila panjang, teks penuh ada di atribut `title`. */}
                      <td className="px-4 py-3 hidden xl:table-cell text-sm max-w-[200px] truncate" title={r.job_goal}>
                        {/* Pekerjaan yang diincar. */}
                        {r.job_goal}
                      </td>
                      {/* Sel lokasi yang diincar, dipotong dengan cara yang sama. */}
                      <td className="px-4 py-3 hidden xl:table-cell text-sm max-w-[160px] truncate" title={r.location_goal}>
                        {/* Pembungkus ikon dan teks lokasi. */}
                        <span className="inline-flex items-center gap-1">
                          {/* Ikon topi wisuda. */}
                          <GraduationCap className="h-3 w-3 text-muted-foreground" />
                          {/* Lokasi. */}
                          {r.location_goal}
                        </span>
                      </td>
                      {/* Sel email. */}
                      <td className="px-4 py-3">
                        {/* Bila email ada, tampil sebagai tautan; bila tidak, tanda hubung. */}
                        {r.email ? (
                          // Tautan `mailto:` yang membuka aplikasi email pengguna.
                          // href: mailto membuka aplikasi email.
                          // className: Kelas tampilan.
                          <a
                            href={`mailto:${r.email}`}
                            className="inline-flex items-center gap-1 text-[#0A5BE0] hover:underline text-sm"
                          >
                            {/* Ikon amplop. */}
                            <Mail className="h-3 w-3" />
                            {/* Teks email dipotong bila panjang. */}
                            {/* Alamat email. */}
                            <span className="truncate max-w-[160px]">{r.email}</span>
                          </a>
                        // Bila tidak ada email:
                        ) : (
                          // Tanda hubung untuk email kosong.
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              // Bilah paginasi, hanya bila halaman lebih dari satu.
              <div className="flex items-center justify-between px-4 py-3 border-t border-[color:var(--border)] text-sm">
                {/* Keterangan rentang baris yang tampil (misalnya 1 sampai 25) dan jumlah total. */}
                <span className="text-xs text-muted-foreground">
                  {/* Rentang baris yang tampil. */}
                  Menampilkan {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, filtered.length)} dari{" "}
                  {/* Jumlah total hasil saring. */}
                  {filtered.length}
                </span>
                {/* Kelompok tombol halaman. */}
                <div className="flex items-center gap-1">
                  {/* Tombol halaman sebelumnya: `Math.max(0, ...)` menjaga nomor tidak negatif; dinonaktifkan di halaman pertama. */}
                  {/* onClick: Halaman sebelumnya; Math.max mencegah nomor negatif. */}
                  {/* disabled: Mati di halaman pertama. */}
                  {/* className: Kelas tampilan. */}
                  <button
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    disabled={page === 0}
                    className="h-8 w-8 rounded-lg border-2 border-[color:var(--border)] bg-white grid place-items-center hover:bg-black/[3%] disabled:opacity-40 transition"
                  >
                    {/* Ikon panah kiri. */}
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  {/* Penunjuk halaman aktif dari total halaman. */}
                  <span className="text-xs text-muted-foreground px-2">
                    {/* Nomor halaman. */}
                    {page + 1} / {totalPages}
                  </span>
                  {/* Tombol halaman berikutnya: `Math.min(...)` menjaga nomor tidak melewati halaman terakhir. */}
                  {/* onClick: Halaman berikutnya, tidak melewati halaman terakhir. */}
                  {/* disabled: Mati di halaman terakhir. */}
                  {/* className: Kelas tampilan. */}
                  <button
                    onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                    disabled={page >= totalPages - 1}
                    className="h-8 w-8 rounded-lg border-2 border-[color:var(--border)] bg-white grid place-items-center hover:bg-black/[3%] disabled:opacity-40 transition"
                  >
                    {/* Ikon panah kanan. */}
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Catatan kaki halaman admin. */}
        {/* CATATAN SIDANG: teks kaki halaman menyebut policy RLS lama bernama authenticated_select_waitinglist dan menyuruh menggantinya. Di database/schema.sql tidak ada policy bernama itu (yang ada: insert oleh pengguna login dan baca milik sendiri), dan ada migrasi draft untuk membuangnya. Kondisi di production belum terverifikasi dari repo. Cara memperbaiki: hapus teks teknis ini dari tampilan, dan pastikan policy baca khusus admin tercatat di schema.sql. */}
        <p className="mt-6 text-center text-xs text-muted-foreground">
          Admin panel · RLS policy{" "}
          {/* Nama policy RLS yang disebut di catatan ini (tulisan statis, bukan hasil pembacaan dari database). */}
          <code className="font-mono text-foreground">authenticated_select_waitinglist</code>
          {" "}— tolong ganti ke role-based policy sebelum production launch.
          {/* Pindah baris di dalam teks. */}
          <br />
          Data refresh: <span className="font-mono">{new Date().toLocaleString("id-ID")}</span>
          {" "}· <a href="https://supabase.com" target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-[#0A5BE0] hover:underline">Buka di Supabase <ExternalLink className="h-3 w-3" /></a>
        </p>
      </main>
    </div>
  );
}

// StatCard : kartu angka ringkasan (ikon berwarna, angka besar, label, dan keterangan tambahan opsional).
// Komponen kartu angka; menerima properti lewat destructuring pada parameter.
function StatCard({
  // Komponen ikon yang dipakai (diganti nama jadi `Icon` agar bisa dipakai sebagai tag JSX).
  icon: Icon,
  // Label kartu.
  label,
  // Angka utama kartu.
  value,
  // Keterangan kecil opsional di bawah label.
  sub,
  // Warna aksen (kode heksadesimal).
  accent,
// Tipe props komponen kartu angka.
}: {
  // Tipe: komponen ikon lucide (sama dengan tipe ikon Users).
  icon: typeof Users;
  // Tipe: teks.
  label: string;
  // Tipe: angka.
  value: number;
  // Tipe: teks opsional (tanda `?`).
  sub?: string;
  // Tipe: teks.
  // warna aksen
  accent: string;
// Akhir tipe props.
}) {
  // Mengembalikan JSX kartu.
  return (
    // Kotak kartu kaca; `overflow-hidden` memotong lingkaran dekorasi yang melewati tepi.
    <div className="glass rounded-2xl p-4 relative overflow-hidden">
      {/* Lingkaran warna kabur di pojok sebagai dekorasi. */}
      {/* className: Lingkaran hiasan di pojok. */}
      {/* style: Warnanya dari props. */}
      <div
        className="absolute -top-2 -right-2 h-12 w-12 rounded-full opacity-20 blur-xl"
        style={{ background: accent }}
      />
      {/* Baris ikon. */}
      <div className="flex items-center justify-between">
        {/* Kotak berwarna aksen tempat ikon. */}
        {/* className: Kotak ikon. */}
        {/* style: Warna dari props. */}
        <div
          className="h-8 w-8 rounded-lg grid place-items-center text-white"
          style={{ background: accent }}
        >
          {/* Ikon yang diteruskan lewat properti `icon`. */}
          <Icon className="h-4 w-4" />
        </div>
      </div>
      {/* Angka besar. */}
      <p className="mt-3 font-display text-2xl md:text-3xl font-extrabold">{value}</p>
      {/* Label. */}
      <p className="text-xs text-muted-foreground mt-0.5">{label}</p>
      {/* Keterangan kecil, hanya bila `sub` terisi. */}
      {sub && <p className="text-xs text-muted-foreground truncate mt-0.5" title={sub}>{sub}</p>}
    </div>
  );
}

// formatDateTime : mengubah teks waktu ISO menjadi tanggal dan jam format Indonesia singkat (contoh "09 Des, 14.30").
function formatDateTime(iso: string): string {
  // Ubah teks ISO menjadi objek Date.
  const d = new Date(iso);
  // Format tanggal dan jam gaya Indonesia (contoh "09 Des, 14.30").
  return d.toLocaleString("id-ID", {
    // Tanggal dua digit.
    day: "2-digit",
    // Bulan singkat.
    month: "short",
    // Jam dua digit.
    hour: "2-digit",
    // Menit dua digit.
    minute: "2-digit",
  });
}

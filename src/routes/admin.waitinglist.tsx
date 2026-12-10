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
  Download, RefreshCw, Search, Filter, Users, Calendar, TrendingUp,
  Loader2, ShieldCheck, ShieldOff, GraduationCap, ChevronLeft, ChevronRight,
  Sparkles, Mail, X, ExternalLink,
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
  id: string;
  full_name: string;
  university: string;
  age: number;
  major: string;
  work_status: string;
  job_goal: string;
  location_goal: string;
  email: string | null;
  user_id: string | null;
  user_agent: string | null;
  referrer: string | null;
  created_at: string;
}

// PAGE_SIZE : jumlah baris per halaman tabel (25).
const PAGE_SIZE = 25;

/**
 * Route : rute `/admin/waitinglist`. `beforeLoad` mengalihkan ke /login bila tidak ada sesi (kecuali mode demo); `head`
 * mengatur judul tab; `component` = AdminWaitinglistPage. Pengecekan peran admin dilakukan di komponen, bukan di sini.
 */
export const Route = createFileRoute("/admin/waitinglist")({
  beforeLoad: async () => {
    if (isMockMode()) return;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw redirect({ to: "/login" });
  },
  head: () => ({ meta: [{ title: "Admin · Waitinglist — Applify" }] }),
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
  const { user, loading: authLoading } = useAuth();
  const [adminState, setAdminState] = useState<AdminState>("checking");
  const [rows, setRows] = useState<WaitinglistEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [page, setPage] = useState(0);

    // load : membaca seluruh pendaftar. Padanan SQL: SELECT * FROM waitinglist ORDER BY created_at DESC. Galat ditampilkan lewat
    // toast; sukses mengisi `rows`. `refreshing` membuat tombol Refresh berputar.
  const load = async () => {
    setRefreshing(true);
    const { data, error } = await supabase
      .from("waitinglist")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) {
      toast.error("Daftar tunggu belum bisa dimuat. Muat ulang halaman, lalu coba lagi. Rincian: " + error.message);
    } else {
      setRows((data as WaitinglistEntry[]) ?? []);
    }
    setLoading(false);
    setRefreshing(false);
  };

    // Efek cek peran. Berjalan lagi bila `user` atau `authLoading` berubah. Padanan SQL: SELECT is_admin FROM profiles WHERE id = :user.id LIMIT 1
    // (`maybeSingle` = nol atau satu baris, tidak melempar galat bila kosong). Ada tiga hasil: tidak login atau mode demo -> forbidden;
    // galat atau bukan admin -> forbidden; admin -> status admin. Variabel `cancelled` mencegah hasil terlambat dipakai bila efek sudah dibersihkan.
  // Cek peran dulu. Tanpa konfirmasi is_admin === true, kueri waitinglist tidak pernah dijalankan.
  useEffect(() => {
    if (authLoading) return;
    if (isMockMode() || !user) {
      setAdminState("forbidden");
      return;
    }
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("is_admin")
        .eq("id", user.id)
        .maybeSingle();
      if (cancelled) return;
      if (error || data?.is_admin !== true) {
        setAdminState("forbidden");
        return;
      }
      setAdminState("admin");
    })();
    return () => {
      cancelled = true;
    };
  }, [user, authLoading]);

    // Efek memuat data: hanya jalan bila status sudah admin (array dependensi [adminState]); tanpa itu tidak ada kueri data.
  useEffect(() => {
    if (adminState !== "admin") return;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminState]);

    // stats : ringkasan angka, dihitung ulang hanya bila `rows` berubah (useMemo). `reduce` membuat peta hitungan per status kerja
    // dan per kampus; kampus diurutkan menurun lalu dipotong 5 teratas. "24 jam" dan "7 hari" membandingkan `created_at` dengan waktu sekarang.
  // Stats
  const stats = useMemo(() => {
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    const total = rows.length;
    const last24h = rows.filter((r) => now - new Date(r.created_at).getTime() < day).length;
    const last7d = rows.filter((r) => now - new Date(r.created_at).getTime() < 7 * day).length;
    const byStatus = rows.reduce<Record<string, number>>((acc, r) => {
      acc[r.work_status] = (acc[r.work_status] || 0) + 1;
      return acc;
    }, {});
    const byUniversity = rows.reduce<Record<string, number>>((acc, r) => {
      const key = r.university || "Tidak diisi";
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});
    const topUniversities = Object.entries(byUniversity)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
    return { total, last24h, last7d, byStatus, topUniversities };
  }, [rows]);

    // filtered : baris yang lolos saringan status kerja dan pencarian (huruf kecil, mencari di nama, kampus, prodi, tujuan, lokasi, email).
    // `(r.email ?? "")` mengganti email kosong dengan teks kosong agar `.includes` tidak error.
  // Filtered rows
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter !== "all" && r.work_status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.full_name.toLowerCase().includes(q) ||
        r.university.toLowerCase().includes(q) ||
        r.major.toLowerCase().includes(q) ||
        r.job_goal.toLowerCase().includes(q) ||
        r.location_goal.toLowerCase().includes(q) ||
        (r.email ?? "").toLowerCase().includes(q)
      );
    });
  }, [rows, query, statusFilter]);

    // Paginasi: `totalPages` minimal 1; `pageRows` = potongan baris untuk halaman aktif (`slice(page * 25, (page + 1) * 25)`).
  // Pagination
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

    // Setiap pencarian atau saringan berubah, kembali ke halaman pertama.
  useEffect(() => {
    setPage(0);
  }, [query, statusFilter]);

    // exportCSV : mengunduh baris yang sudah tersaring sebagai file CSV. Langkah: tolak bila kosong; susun baris judul dan baris data
    // (tiap sel lewat csvCell); gabung dengan baris baru; awali BOM; buat Blob dan alamat sementara (URL.createObjectURL); klik tautan
    // tak terlihat untuk mengunduh; lepaskan alamat sementara. Nama file memuat tanggal hari ini.
  // CSV export
  const exportCSV = () => {
    if (filtered.length === 0) {
      toast.error("Tidak ada data untuk diexport");
      return;
    }
    const headers = [
      "created_at", "full_name", "university", "age", "major", "work_status",
      "job_goal", "location_goal", "email", "user_id", "referrer",
    ];
    // csvCell menetralkan sel yang diawali = + - @ tab atau CR supaya isian publik tidak jadi rumus di Excel (BS-06).
    const lines = [
      headers.join(","),
      ...filtered.map((r) =>
        headers.map((h) => csvCell((r as any)[h])).join(",")
      ),
    ];
    const csv = lines.join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `applify-waitinglist-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Berhasil export ${filtered.length} baris`);
  };

    // Layar 1: menunggu cek peran. Tidak ada data pendaftar di layar ini.
  if (adminState === "checking") {
    return (
      <div className="min-h-screen bg-[#F4F1E8] flex items-center justify-center" role="status" aria-live="polite">
        <Loader2 className="h-8 w-8 animate-spin text-[#0A5BE0]" aria-hidden="true" />
        <span className="ml-3 text-muted-foreground">Memeriksa akses admin...</span>
      </div>
    );
  }

    // Layar 2: akses ditolak (403) bila bukan admin, tidak login, atau cek gagal.
  if (adminState === "forbidden") {
    return (
      <div className="min-h-screen bg-[#F4F1E8] flex items-center justify-center px-4">
        <div className="max-w-md w-full glass rounded-2xl p-8 text-center">
          <div className="mx-auto h-14 w-14 rounded-full bg-[#C0341A]/10 grid place-items-center">
            <ShieldOff className="h-6 w-6 text-[#C0341A]" />
          </div>
          <h1 className="mt-5 font-display text-2xl font-extrabold">403 — Akses Ditolak</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Email <span className="font-mono text-foreground">{user?.email ?? "(belum login)"}</span> belum
            punya akses ke admin panel. Hubungi super-admin untuk diinvite.
          </p>
          <Link
            to="/"
            className="mt-5 inline-flex items-center gap-1.5 h-10 px-4 rounded-xl gradient-primary text-white text-sm font-semibold hover:opacity-90 transition"
          >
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
    <div className="min-h-screen bg-[#F4F1E8]">
      <header className="sticky top-0 z-30 backdrop-blur-md bg-[#F4F1E8]/85 border-b border-[color:var(--border)]">
        <div className="max-w-7xl mx-auto px-4 md:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link to="/" className="flex items-center gap-2">
              <div className="grid h-9 w-9 place-items-center rounded-lg gradient-primary text-white font-bold">A</div>
              <span className="text-lg font-bold">Applify</span>
            </Link>
            <span className="hidden sm:inline-flex items-center gap-1.5 h-6 px-2 rounded-full bg-[#16150F] text-[#D2F801] text-xs font-bold uppercase tracking-wider">
              <ShieldCheck className="h-3 w-3" /> Admin
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={load}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border-2 border-[color:var(--border)] bg-white text-sm font-semibold hover:bg-black/[3%] transition disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              onClick={exportCSV}
              disabled={filtered.length === 0}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl gradient-primary text-white text-sm font-semibold hover:opacity-90 transition disabled:opacity-60"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Export CSV</span>
              <span className="sm:hidden">CSV</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 md:px-8 py-8">
        {/* Title */}
        <div className="mb-6">
          <p className="text-xs uppercase tracking-[0.22em] text-[#0A5BE0] font-bold">Waitinglist</p>
          <h1 className="mt-1 font-display text-2xl md:text-3xl font-extrabold tracking-tight">
            Early Access <span className="text-gradient-primary">Pendaftar.</span>
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Daftar calon pengguna yang isi waitinglist Applify.
          </p>
        </div>

        {/* Stats cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
          <StatCard icon={Users} label="Total" value={stats.total} accent="#0A5BE0" />
          <StatCard icon={Sparkles} label="24 jam" value={stats.last24h} accent="#D2F801" />
          <StatCard icon={Calendar} label="7 hari" value={stats.last7d} accent="#1C9656" />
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
          <div className="glass rounded-2xl p-5 mb-6">
            <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground font-bold mb-3">
              Breakdown Status Kerja
            </p>
            <div className="space-y-2">
              {Object.entries(stats.byStatus)
                .sort((a, b) => b[1] - a[1])
                .map(([status, count]) => {
                  const pct = stats.total > 0 ? (count / stats.total) * 100 : 0;
                  return (
                    <button
                      key={status}
                      onClick={() => setStatusFilter(statusFilter === status ? "all" : status)}
                      className={`block w-full text-left rounded-lg p-2 -mx-2 transition ${
                        statusFilter === status ? "bg-[#0A5BE0]/[6%]" : "hover:bg-black/[3%]"
                      }`}
                    >
                      <div className="flex items-center justify-between text-sm mb-1">
                        <span className="font-semibold">{status}</span>
                        <span className="text-muted-foreground">
                          {count} · {pct.toFixed(0)}%
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-black/[8%] overflow-hidden">
                        <div
                          className="h-full gradient-primary transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
            </div>
            {statusFilter !== "all" && (
              <button
                onClick={() => setStatusFilter("all")}
                className="mt-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              >
                <X className="h-3 w-3" /> Reset filter
              </button>
            )}
          </div>
        )}

        {/* Filter bar */}
        <div className="glass rounded-2xl p-3 mb-4 flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari nama, email, universitas, prodi, job goal…"
              className="w-full h-10 pl-10 pr-3 rounded-lg border-2 border-[color:var(--border)] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/30 focus:border-[#0A5BE0]"
            />
            {query && (
              <button
                onClick={() => setQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 h-7 w-7 rounded grid place-items-center text-muted-foreground hover:bg-black/[5%]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="relative sm:w-56">
            <Filter className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full h-10 pl-10 pr-3 rounded-lg border-2 border-[color:var(--border)] bg-white text-sm appearance-none focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/30 focus:border-[#0A5BE0]"
            >
              <option value="all">Semua status</option>
              {Object.keys(stats.byStatus).sort().map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Table */}
        {loading ? (
          <div className="glass rounded-2xl p-12 flex flex-col items-center gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-[#0A5BE0]" />
            <p className="text-sm text-muted-foreground font-mono uppercase tracking-widest text-xs">
              Memuat data…
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="glass rounded-2xl p-12 text-center">
            <div className="mx-auto h-12 w-12 rounded-full bg-black/[5%] grid place-items-center">
              <Users className="h-5 w-5 text-muted-foreground" />
            </div>
            <h3 className="mt-3 font-display text-lg font-bold">Belum ada data</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {query || statusFilter !== "all"
                ? "Coba reset filter di atas."
                : "Belum ada yang submit waitinglist Applify."}
            </p>
          </div>
        ) : (
          <div className="glass rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-black/[3%] text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="text-left font-semibold px-4 py-3">Waktu</th>
                    <th className="text-left font-semibold px-4 py-3">Nama</th>
                    <th className="text-left font-semibold px-4 py-3 hidden md:table-cell">Asal</th>
                    <th className="text-left font-semibold px-4 py-3 hidden lg:table-cell">Prodi</th>
                    <th className="text-left font-semibold px-4 py-3 hidden lg:table-cell">Status</th>
                    <th className="text-left font-semibold px-4 py-3 hidden xl:table-cell">Job Goal</th>
                    <th className="text-left font-semibold px-4 py-3 hidden xl:table-cell">Lokasi Goal</th>
                    <th className="text-left font-semibold px-4 py-3">Email</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((r, i) => (
                    <tr
                      key={r.id}
                      className={`border-t border-[color:var(--border)] hover:bg-[#0A5BE0]/[3%] transition ${
                        i % 2 === 0 ? "bg-white" : "bg-[#FBF9F2]"
                      }`}
                    >
                      <td className="px-4 py-3 whitespace-nowrap text-xs text-muted-foreground font-mono">
                        {formatDateTime(r.created_at)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold">{r.full_name}</div>
                        <div className="text-xs text-muted-foreground md:hidden">
                          {r.university} · {r.age} th
                        </div>
                      </td>
                      <td className="px-4 py-3 hidden md:table-cell">
                        <div className="text-sm">{r.university}</div>
                        <div className="text-xs text-muted-foreground">{r.age} tahun</div>
                      </td>
                      <td className="px-4 py-3 hidden lg:table-cell text-sm">{r.major}</td>
                      <td className="px-4 py-3 hidden lg:table-cell">
                        <span className="inline-flex items-center h-6 px-2 rounded-full bg-[#0A5BE0]/10 text-[#0A5BE0] text-xs font-semibold">
                          {r.work_status}
                        </span>
                      </td>
                      <td className="px-4 py-3 hidden xl:table-cell text-sm max-w-[200px] truncate" title={r.job_goal}>
                        {r.job_goal}
                      </td>
                      <td className="px-4 py-3 hidden xl:table-cell text-sm max-w-[160px] truncate" title={r.location_goal}>
                        <span className="inline-flex items-center gap-1">
                          <GraduationCap className="h-3 w-3 text-muted-foreground" />
                          {r.location_goal}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {r.email ? (
                          <a
                            href={`mailto:${r.email}`}
                            className="inline-flex items-center gap-1 text-[#0A5BE0] hover:underline text-sm"
                          >
                            <Mail className="h-3 w-3" />
                            <span className="truncate max-w-[160px]">{r.email}</span>
                          </a>
                        ) : (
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
              <div className="flex items-center justify-between px-4 py-3 border-t border-[color:var(--border)] text-sm">
                <span className="text-xs text-muted-foreground">
                  Menampilkan {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, filtered.length)} dari{" "}
                  {filtered.length}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    disabled={page === 0}
                    className="h-8 w-8 rounded-lg border-2 border-[color:var(--border)] bg-white grid place-items-center hover:bg-black/[3%] disabled:opacity-40 transition"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="text-xs text-muted-foreground px-2">
                    {page + 1} / {totalPages}
                  </span>
                  <button
                    onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                    disabled={page >= totalPages - 1}
                    className="h-8 w-8 rounded-lg border-2 border-[color:var(--border)] bg-white grid place-items-center hover:bg-black/[3%] disabled:opacity-40 transition"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <p className="mt-6 text-center text-xs text-muted-foreground">
          Admin panel · RLS policy{" "}
          <code className="font-mono text-foreground">authenticated_select_waitinglist</code>
          {" "}— tolong ganti ke role-based policy sebelum production launch.
          <br />
          Data refresh: <span className="font-mono">{new Date().toLocaleString("id-ID")}</span>
          {" "}· <a href="https://supabase.com" target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-[#0A5BE0] hover:underline">Buka di Supabase <ExternalLink className="h-3 w-3" /></a>
        </p>
      </main>
    </div>
  );
}

// StatCard : kartu angka ringkasan (ikon berwarna, angka besar, label, dan keterangan tambahan opsional).
function StatCard({
  icon: Icon,
  label,
  value,
  sub,
  accent,
}: {
  icon: typeof Users;
  label: string;
  value: number;
  sub?: string;
  accent: string;
}) {
  return (
    <div className="glass rounded-2xl p-4 relative overflow-hidden">
      <div
        className="absolute -top-2 -right-2 h-12 w-12 rounded-full opacity-20 blur-xl"
        style={{ background: accent }}
      />
      <div className="flex items-center justify-between">
        <div
          className="h-8 w-8 rounded-lg grid place-items-center text-white"
          style={{ background: accent }}
        >
          <Icon className="h-4 w-4" />
        </div>
      </div>
      <p className="mt-3 font-display text-2xl md:text-3xl font-extrabold">{value}</p>
      <p className="text-xs text-muted-foreground mt-0.5">{label}</p>
      {sub && <p className="text-xs text-muted-foreground truncate mt-0.5" title={sub}>{sub}</p>}
    </div>
  );
}

// formatDateTime : mengubah teks waktu ISO menjadi tanggal dan jam format Indonesia singkat (contoh "09 Des, 14.30").
function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

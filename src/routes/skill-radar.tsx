/**
 * src/routes/skill-radar.tsx : halaman PETA SKILL (URL /skill-radar), grafik radar enam bidang teknologi.
 *
 * PERAN FILE
 * Halaman membaca skill milik pengguna dari tabel `user_skills` di Supabase, mencocokkan nama skill ke enam bidang
 * (Frontend, Backend, UI/UX, Cloud/DevOps, Data/AI, Agile/Soft), lalu menggambar grafik radar SVG: poligon biru =
 * tingkat skill pengguna, poligon garis putus-putus abu-abu = "patokan perkiraan" yang angkanya TETAP di kode
 * (bukan hasil hitung dari data lowongan atau survei, hal yang juga ditegaskan lewat teks di halaman). Di sisi
 * kanan ditampilkan bidang yang selisihnya lebih dari 10 poin beserta saran singkat dan tautan ke /profile untuk
 * menambah skill. Skill yang tidak cocok dengan enam bidang tetap ditampilkan di daftar terpisah.
 *
 * ROUTING BERBASIS FILE (TanStack Router)
 * Nama file skill-radar.tsx otomatis menjadi URL /skill-radar (plugin TanStackRouterVite menulis daftar rute ke
 * src/routeTree.gen.ts). Mirip satu baris di routes/web.php Laravel yang dilindungi middleware 'auth', tetapi daftar
 * rutenya dibuat otomatis dari nama file.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil dari: menu samping "Peta Skill" (src/lib/navItems.ts, digambar oleh src/components/app/AppShell.tsx).
 * Memanggil:
 *   - src/lib/skillRadar.ts (logika murni pemetaan skill ke bidang: buildRadarData, findGaps, describeRadar, dll.;
 *     dites oleh tests/skillRadar.test.ts),
 *   - Supabase langsung dari browser: tabel `user_skills` (hanya SELECT; skill diisi lewat halaman /profile),
 *   - src/contexts/AuthContext.tsx (hook useAuth untuk id pengguna) dan src/components/ErrorState.tsx.
 * Tidak memanggil backend Fastify dan tidak menulis apa pun ke database.
 * Analogi Laravel: satu controller method `index()` yang menjalankan `UserSkill::where('user_id', auth()->id())->get()`
 * lalu mengirim hasilnya ke view Blade yang menggambar grafik.
 *
 * DAFTAR ISI
 *   - Route                         : rute /skill-radar (beforeLoad penjaga login, head, component).
 *   - SVG_SIZE, CENTER, MAX_RADIUS  : konstanta geometri kanvas SVG.
 *   - coord(value, index, total)    : ubah (nilai 0-100, nomor sumbu) menjadi titik x,y di kanvas.
 *   - polyPath(data, key, constant) : bentuk atribut `d` path SVG untuk satu poligon.
 *   - SkillPage                     : komponen halaman (ambil data, pilih tampilan).
 *   - UnmatchedSkills               : daftar skill di luar enam bidang.
 *   - RadarScene                    : gambar radar SVG.
 *   - RadarTable                    : tabel angka alternatif untuk pembaca layar.
 *   - AXIS_GUIDANCE                 : saran teks per bidang.
 *   - ActionableInsights            : kartu bidang yang perlu diperkuat.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Dari mana angka "patokan" (garis putus-putus)?
 *   J: Konstanta tetap `market` pada daftar AXES di src/lib/skillRadar.ts (90, 80, 70, 65, 85, 75). Bukan hasil
 *      hitungan dari lowongan atau survei; halaman sendiri menyebutnya "patokan perkiraan, gambaran kasar".
 *   T: Bagaimana nama skill dicocokkan ke bidang?
 *   J: Nama dan kategori skill dicari kata kuncinya per bidang (hasKeyword, kata utuh, bukan potongan kata), misalnya
 *      "react" -> Frontend. Skill tanpa kata kunci yang cocok masuk daftar "Skill di luar enam bidang".
 *   T: Kenapa titik pada grafik dihitung dengan sin dan cos?
 *   J: Tiap bidang adalah satu sumbu yang dibagi rata di lingkaran (sudut = 2*PI*nomor/jumlah). Jarak dari pusat =
 *      nilai/100 dikali jari-jari maksimum. x = pusat + jari*cos(sudut), y = pusat + jari*sin(sudut). Dikurangi
 *      PI/2 supaya sumbu pertama mengarah ke atas (jam 12), bukan ke kanan.
 *   T: Apakah akun asli bisa melihat data contoh?
 *   J: Tidak. DEMO_SKILLS hanya dipakai bila VITE_MOCK_MODE=true (isMockMode()); akun asli yang belum punya skill
 *      mendapat pesan kosong, bukan angka karangan.
 */

// createFileRoute = pembuat definisi rute untuk file ini; redirect = objek pengalihan yang dilempar dari
// beforeLoad; Link = tautan internal SPA tanpa muat ulang halaman penuh.
import { createFileRoute, redirect, Link } from "@tanstack/react-router";
// supabase = klien supabase-js (satu objek untuk Auth, query tabel, RPC). Dipakai membaca sesi di beforeLoad
// dan menarik tabel user_skills.
import { supabase } from "@/lib/supabase";
// Kerangka halaman aplikasi (menu navigasi + area isi). Mirip layout Blade yang di-@extends.
import AppShell from "@/components/app/AppShell";
// lucide-react = pustaka ikon SVG berupa komponen React (Activity, BookOpen, ArrowRight, AlertTriangle, Loader2, Info).
import { Activity, BookOpen, ArrowRight, AlertTriangle, Loader2, Info } from "lucide-react";
// useState = "variabel" komponen (ganti nilainya lewat setter -> layar digambar ulang).
// useEffect = kode yang jalan SESUDAH layar digambar dan dijalankan ulang bila dependensinya berubah.
// useCallback = menyimpan sebuah fungsi supaya identitasnya sama antar render selama dependensinya tetap.
import { useCallback, useEffect, useState } from "react";
// useAuth = hook sesi login dari AuthContext (src/contexts/AuthContext.tsx); darinya diambil `user.id`.
import { useAuth } from "@/contexts/AuthContext";
// Kotak galat standar dengan tombol "Coba lagi".
import { ErrorState } from "@/components/ErrorState";
// describeError = mengubah galat mentah (jaringan, RLS, JWT kedaluwarsa, dst.) menjadi kalimat Indonesia yang ramah.
import { describeError } from "@/lib/authErrors";
// isMockMode = flag mode demo (VITE_MOCK_MODE=true) dari src/lib/appConfig.ts.
import { isMockMode } from "@/lib/appConfig";
// Logika murni dan konstanta dari src/lib/skillRadar.ts:
//   buildRadarData        : skill pengguna -> {data, status, unmatched, ...}; status "empty" | "unmatched" | "ok";
//   describeRadar         : ringkasan teks untuk pembaca layar;
//   findGaps              : bidang yang tertinggal lebih dari 10 poin dari patokan, diurutkan terbesar dulu;
//   unmatchedSkillLabels  : nama skill di luar enam bidang (tanpa duplikat);
//   DEMO_SKILLS           : data contoh khusus mode demo;
//   UNMATCHED_SECTION_*   : judul dan teks bagian "skill di luar enam bidang";
//   SkillAxis, UserSkillRow : tipe (import `type` dihapus saat build; hanya untuk pemeriksaan TypeScript).
import {
  // Menyusun angka enam bidang dari daftar skill.
  buildRadarData,
  // Membuat kalimat ringkas grafik untuk pembaca layar.
  describeRadar,
  // Mencari bidang yang selisihnya besar dari patokan.
  findGaps,
  // Mencari skill yang tidak masuk bidang mana pun.
  unmatchedSkillLabels,
  // Data skill contoh untuk mode demo.
  DEMO_SKILLS,
  // Teks penjelas bagian skill di luar bidang.
  UNMATCHED_SECTION_TEXT,
  // Judul bagian itu.
  UNMATCHED_SECTION_TITLE,
  // Tipe satu sumbu grafik.
  type SkillAxis,
  // Tipe satu baris skill dari database.
  type UserSkillRow,
// Semuanya dari src/lib/skillRadar.
} from "@/lib/skillRadar";
// loginSearchWithRedirect = bangun query ?redirect=<alamat sekarang> untuk /login, setelah divalidasi supaya tidak
// bisa dipakai untuk open redirect.
import { loginSearchWithRedirect } from "@/lib/authRedirect";

/**
 * Route : definisi rute /skill-radar.
 *
 * Opsi: beforeLoad (penjaga login), head (judul tab), component (SkillPage). String path di `createFileRoute`
 * harus sama dengan nama file. Efek samping saat modul dimuat: tidak ada.
 * Kalau diubah: menghapus beforeLoad membuat halaman terbuka tanpa login (data tetap dijaga RLS Supabase sehingga
 * pengguna anonim hanya mendapat daftar kosong atau galat).
 */
export const Route = createFileRoute("/skill-radar")({
  // beforeLoad: jalan SEBELUM komponen dirender (mirip middleware 'auth' Laravel). `{ location }` = destructuring
  // argumen: objek lokasi saat ini (path + query).
  // 1) Mode demo -> lolos. 2) supabase.auth.getSession() membaca sesi tersimpan di browser; bentuk jawaban
  // `{ data: { session } }`. 3) Tanpa sesi -> `throw redirect(...)` ke /login dengan ?redirect=<halaman ini> agar
  // sesudah login pengguna kembali ke Peta Skill.
  beforeLoad: async ({ location }) => {
    // Mode demo: lewati pemeriksaan sesi.
    if (isMockMode()) return;
    // Baca sesi login tersimpan; destructuring bersarang mengambil `data.session`.
    const { data: { session } } = await supabase.auth.getSession();
    // Belum login: alihkan ke /login dengan `?redirect=<halaman ini>` agar setelah login pengguna kembali ke Peta Skill.
    if (!session) throw redirect({ to: "/login", search: loginSearchWithRedirect(location) });
  },
  // head: judul tab browser untuk halaman ini.
  head: () => ({ meta: [{ title: "Peta Skill — Applify" }] }),
  // component: fungsi SkillPage digambar saat URL cocok dengan /skill-radar.
  component: SkillPage,
});

/**
 * Geometri radar. Kanvas SVG berukuran 400x400 satuan (viewBox), pusat radar di (200, 200), dan jari-jari maksimum
 * 150 satuan, sehingga tersisa ruang 50 satuan di tiap sisi untuk label bidang. Nilai 100% berada tepat di
 * jarak 150 dari pusat.
 * Kalau diubah: memperbesar MAX_RADIUS tanpa menaikkan SVG_SIZE/CENTER membuat label terpotong di tepi.
 */
/* ── Geometri radar ── */
// Ukuran kanvas SVG 400, titik tengah 200, jari-jari maksimal 150 (satuan viewBox).
const SVG_SIZE = 400, CENTER = 200, MAX_RADIUS = 150;
/**
 * coord : mengubah satu nilai pada satu sumbu menjadi titik koordinat di kanvas SVG.
 *
 * Parameter:
 *   - value : nilai 0 sampai 100 (persen).
 *   - index : nomor sumbu, 0 sampai total-1.
 *   - total : jumlah sumbu (bidang) pada radar; di Applify enam.
 * Mengembalikan { x, y, angle } (angle dalam radian).
 * Langkah:
 *   1. angle = 2*PI * index/total  - PI/2. Membagi lingkaran penuh (2*PI) menjadi `total` bagian sama besar;
 *      mengurangi PI/2 (90 derajat) memutar titik awal dari "jam 3" ke "jam 12".
 *   2. r = value/100 * MAX_RADIUS: jarak dari pusat, linear terhadap nilai.
 *   3. x = CENTER + r*cos(angle), y = CENTER + r*sin(angle). Sumbu y SVG menghadap ke BAWAH, sehingga urutan sumbu
 *      berputar searah jarum jam.
 * Efek samping: tidak ada (fungsi murni).
 * Kalau diubah: menghapus `- Math.PI / 2` memutar seluruh grafik 90 derajat (sumbu pertama ke kanan);
 * mengganti MAX_RADIUS menskala grafik.
 */
const coord = (value: number, index: number, total: number) => {
  // Sudut sumbu ke-`index`: putaran penuh dibagi rata (2π dibagi jumlah sumbu) lalu digeser -90 derajat supaya sumbu pertama menghadap ke atas.
  const angle = (Math.PI * 2 * index) / total - Math.PI / 2;
  // Jarak dari pusat: nilai 0 sampai 100 dikali jari-jari maksimal.
  const r = (value / 100) * MAX_RADIUS;
  // Koordinat titik di kanvas dengan rumus lingkaran (cos untuk x, sin untuk y).
  return { x: CENTER + r * Math.cos(angle), y: CENTER + r * Math.sin(angle), angle };
};
/**
 * polyPath : menyusun atribut `d` (data path) SVG untuk satu poligon yang menghubungkan semua sumbu.
 *
 * Parameter:
 *   - data     : daftar bidang (SkillAxis[]).
 *   - key      : "userLevel" (skill pengguna) atau "marketDemand" (patokan); null bila memakai `constant`.
 *   - constant : (opsional, bawaan null) bila diisi, SEMUA sumbu memakai nilai ini; dipakai untuk menggambar
 *                cincin jaring laba-laba pada level 20, 40, 60, 80, 100.
 * Mengembalikan teks seperti "M x,y L x,y ... Z" (M = pindah ke titik pertama, L = garis ke titik berikutnya,
 * Z = tutup poligon).
 * Catatan sintaks: `item[key as "userLevel"] as number` hanyalah "bujukan" tipe TypeScript; saat berjalan nilainya
 * `item.userLevel` atau `item.marketDemand` sesuai `key`. `constant !== null ? constant : ...` memilih nilai tetap
 * bila ada.
 * Kalau diubah: mengganti " Z" menjadi string kosong membuat poligon tidak tertutup (satu sisi hilang).
 */
const polyPath = (data: SkillAxis[], key: "userLevel" | "marketDemand" | null, constant: number | null = null) =>
  // Telusuri tiap sumbu untuk membuat titik poligon.
  data.map((item, i) => {
    // Nilai tiap titik: konstanta (untuk jaring laba-laba) atau nilai `userLevel` atau `marketDemand` sumbu itu.
    const val = constant !== null ? constant : (item[key as "userLevel"] as number);
    // Ubah nilai menjadi koordinat kanvas.
    const { x, y } = coord(val, i, data.length);
    // Perintah path SVG: "M" (pindah) untuk titik pertama dan "L" (garis) untuk titik berikutnya.
    // Perintah gambar SVG: titik pertama memakai M (pindah pena), berikutnya L (tarik garis).
    return `${i === 0 ? "M" : "L"} ${x},${y}`;
  // Gabungkan semua titik, lalu Z menutup bentuk menjadi poligon.
  }).join(" ") + " Z";

/**
 * SkillPage : komponen halaman /skill-radar.
 *
 * Tidak menerima props. Mengembalikan JSX: layar memuat, atau AppShell dengan salah satu dari tiga isi (galat,
 * kosong/tidak cocok, grafik).
 *
 * Langkah kerja:
 *   1. Ambil `user` dari useAuth, siapkan state skills, loading, error.
 *   2. `load` (useCallback) membaca tabel user_skills milik pengguna; useEffect memanggilnya saat halaman muncul.
 *   3. Setiap render menghitung `built = buildRadarData(skills)` (fungsi murni di skillRadar.ts).
 *   4. Pilih data yang digambar: data contoh (hanya mode demo) atau hasil buildRadarData.
 *   5. Tiga tampilan: loading -> spinner; error -> ErrorState; data kosong -> kartu pesan + tautan ke /profile;
 *      selain itu grafik + tabel + kartu selisih + daftar skill di luar bidang.
 *
 * Efek samping: satu SELECT ke Supabase. Tidak menulis database.
 * Kalau diubah: mengganti `[load]` di useEffect atau `[user?.id]` di useCallback menentukan kapan data dibaca
 * ulang; bila `[user?.id]` dikosongkan, `load` terus memakai id pengguna yang lama sehingga data akun sebelumnya bisa tetap tampil setelah ganti akun.
 */
function SkillPage() {
  // Ambil pengguna login dari AuthContext. `user` bisa null/undefined sesaat sebelum sesi terbaca.
  // Pengguna login dari AuthContext.
  const { user } = useAuth();
  // Daftar baris user_skills. Tipe generik `useState<UserSkillRow[]>([])`: array kosong di awal, isinya baris skill.
  const [skills, setSkills] = useState<UserSkillRow[]>([]);
  // Awalnya true: halaman menampilkan spinner sampai bacaan pertama selesai (sukses atau gagal).
  const [loading, setLoading] = useState(true);
  // Pesan galat siap tampil; string kosong = tidak ada galat.
  const [error, setError] = useState("");

  /**
   * load : membaca skill milik pengguna dari Supabase.
   *
   * `useCallback(fn, [user?.id])` membuat fungsi baru hanya bila id pengguna berubah. Itu penting karena `load`
   * jadi dependensi useEffect di bawah dan juga dipakai sebagai onRetry; tanpa useCallback efeknya berulang tiap render.
   * Langkah:
   *   1. Belum ada user (sesi berakhir) -> kosongkan skill dan galat, matikan loading, berhenti (BS-07: jangan
   *      menyisakan skill akun lama).
   *   2. Nyalakan loading, hapus galat lama.
   *   3. Mode demo: skills dikosongkan lalu `return` (DEMO_SKILLS yang akan dipakai di bawah).
   *   4. Query Supabase (padanan SQL: SELECT name, category, proficiency_level FROM user_skills WHERE user_id = ?).
   *      `{ data, error: dbError }` = destructuring dengan ganti nama supaya tidak bentrok dengan state `error`.
   *   5. Ada galat -> `throw dbError` supaya ditangani blok catch yang sama dengan galat lain.
   *   6. `(data as UserSkillRow[]) || []` : data dipaksa bertipe daftar baris; bila null dipakai array kosong.
   * Galat: catch menerjemahkan dengan describeError (pesan Indonesia). `finally` selalu mematikan loading.
   * Kalau diubah: menghapus `.eq("user_id", user.id)` tetap aman karena RLS membatasi baris ke pemiliknya, tetapi
   * bergantung pada kebijakan database; menambah kolom pada select diperlukan bila logika pencocokan memakai kolom itu.
   */
  const load = useCallback(async () => {
    // Tanpa id pengguna (sesi berakhir atau belum terbaca): bersihkan data.
    if (!user?.id) {
      // BS-07: bersihkan skill akun lama saat sesi berakhir.
      // Kosongkan daftar skill agar skill akun lama tidak tertinggal di layar.
      setSkills([]);
      // Hapus galat lama.
      setError("");
      // Matikan penanda memuat.
      setLoading(false);
      // Berhenti: tidak ada yang dibaca.
      return;
    }
    // Nyalakan penanda memuat.
    setLoading(true);
    // Hapus galat lama.
    setError("");
    // Blok `try`: pembacaan Supabase bisa gagal.
    try {
      // Mode demo: daftar skill kosong (data contoh dipasang lebih bawah).
      if (isMockMode()) { setSkills([]); return; }
      /**
       * Baca skill milik pengguna. Padanan SQL: `SELECT name, category, proficiency_level FROM user_skills WHERE user_id = :userId`. Padanan Eloquent: `UserSkill::where('user_id', $userId)->get(['name','category','proficiency_level'])`.
       * Kalau diubah: bila `.eq("user_id", user.id)` dihapus, kueri bergantung seluruhnya pada RLS database untuk membatasi baris; tanpa RLS pengguna melihat skill semua orang.
       */
      // SQL: SELECT name, category, proficiency_level FROM user_skills WHERE user_id = :uid;
      // Eloquent: UserSkill::where('user_id', auth()->id())->get(['name','category','proficiency_level']);
      // Cara lain yang hasilnya sama: memakai profileService yang sudah membaca tabel yang sama. Kalau .eq dihapus, RLS di database tetap hanya mengembalikan skill milik pengguna.
      const { data, error: dbError } = await supabase.from("user_skills").select("name, category, proficiency_level").eq("user_id", user.id);
      // Ada galat dari Supabase: lempar ke `catch`.
      if (dbError) throw dbError;
      // Simpan hasil (larik kosong bila null).
      setSkills((data as UserSkillRow[]) || []);
    } catch (e) {
      // Galat database ditangkap di sini.
      // Ubah galat menjadi pesan Indonesia.
      setError(describeError(e, "Skill kamu belum bisa dimuat."));
    } finally {
      // Matikan penanda memuat.
      // finally: spinner dimatikan apa pun hasilnya.
      setLoading(false);
    }
  // Dependensi [user?.id] pada useCallback: fungsi muat dibuat ulang hanya bila pengguna berganti. Kalau array dikosongkan, fungsi mengingat user yang masih kosong dan skill tidak pernah termuat.
  }, [user?.id]);

  // Efek pemuatan: dependensi `[load]` -> jalan saat halaman muncul dan saat `load` berubah (id pengguna berganti).
  // Kurung kurawal membungkus pemanggilan supaya fungsi efek tidak mengembalikan Promise (efek hanya boleh
  // mengembalikan fungsi pembersih atau tidak ada).
  /**
   * Panggil `load` saat halaman tampil dan saat `load` berubah (ganti pengguna).
   * Cara lain yang hasilnya sama: memanggil query langsung di dalam efek tanpa `useCallback`; di sini `load` dipisah agar bisa dipakai tombol "Coba lagi".
   */
  useEffect(() => { load(); }, [load]);

  // Hitung data radar dari skill yang sudah dimuat. Tidak di-memoize (tanpa useMemo) karena murah: enam bidang x
  // beberapa puluh skill. Hasil `built`: { data: SkillAxis[], status: "empty" | "unmatched" | "ok", unmatched, ... }.
  // Hitung data radar dari skill yang dimuat (status "empty", "unmatched", atau "ok").
  const built = buildRadarData(skills);
  // Penentu tampilan data contoh. Syaratnya dua-duanya: mode demo aktif DAN radar nyata belum "ok".
  // Data contoh hanya muncul di mode demo eksplisit; akun asli tidak pernah melihat angka karangan.
  // Tampilkan data contoh hanya di mode demo dan bila radar nyata belum "ok".
  const demo = isMockMode() && built.status !== "ok";
  // Data yang benar-benar digambar: contoh (hanya mode demo) atau hasil nyata. `built.data` kosong bila status
  // "empty" atau "unmatched", sehingga kartu pesan yang tampil.
  // Data yang digambar: contoh (mode demo) atau hasil nyata.
  const data = demo ? DEMO_SKILLS : built.data;

  // Selama membaca data: tampilkan spinner di dalam AppShell (role="status" memberi tahu pembaca layar).
  // Selama memuat tampilkan pemutar di dalam kerangka halaman.
  if (loading) {
    // Selagi memuat: kembalikan spinner di dalam kerangka halaman.
    return <AppShell><div role="status" className="flex items-center justify-center h-[60vh]"><Loader2 className="h-8 w-8 animate-spin text-[#0A5BE0]" aria-label="Memuat" /></div></AppShell>;
  }

  // Susunan tampilan (JSX) di bawah. Komentar tidak boleh ditaruh di dalam JSX, jadi strukturnya dijelaskan di sini:
  //   1. <header>        : judul "Peta Skill" dan penjelasan bahwa peta hanya untuk enam bidang teknologi.
  //   2. Ternary bersarang `error ? A : data.length === 0 ? B : C`:
  //        A (error)       : <ErrorState> dengan tombol "Coba lagi" yang memanggil load.
  //        B (data kosong) : kartu putus-putus oranye. Judul beda menurut status ("empty" = skill belum ada di profil;
  //                          "unmatched" = ada skill tetapi tidak cocok). Tautan "Buka Profil Saya" ke /profile.
  //                          Pada status "unmatched" ditambahkan <UnmatchedSkills> supaya skill tetap terlihat.
  //        C (ada data)    : bila demo, catatan "Mode demo: angka ... contoh"; kotak info bahwa garis putus-putus
  //                          hanya patokan perkiraan; grid dua kolom (kiri: RadarScene + RadarTable, kanan:
  //                          ActionableInsights; `order-1/order-2` membalik urutan di ponsel supaya kartu insight
  //                          tampil dulu); lalu UnmatchedSkills (tidak tampil di mode demo).
  // `{kondisi && <elemen />}` = gambar elemen hanya bila kondisi benar.
  return (
    // Kerangka halaman dengan menu.
    <AppShell>
      {/* Kepala halaman: judul dan penjelasan. */}
      <header className="mb-6">
        {/* Judul "Peta Skill". */}
        <h1 className="font-display text-2xl md:text-3xl font-extrabold tracking-tight">Peta Skill</h1>
        {/* Penjelasan bahwa peta hanya untuk enam bidang teknologi. */}
        <p className="text-muted-foreground text-sm mt-1">Lihat skill di profilmu dibandingkan dengan patokan perkiraan untuk enam bidang teknologi. Peta ini belum mencakup bidang non-teknologi seperti akuntansi, perhotelan, atau kesehatan.</p>
      </header>

      {/* Ternary bersarang: galat, data kosong, atau ada data. */}
      {error ? (
        // Keadaan galat: kotak galat dengan tombol coba lagi (`onRetry` memanggil `load`).
        <ErrorState title="Peta skill belum bisa dimuat" message={error} onRetry={load} />
      // Bila tidak ada galat tetapi data grafik kosong:
      ) : data.length === 0 ? (
        // Keadaan data kosong: kartu putus-putus oranye.
        <div className="rounded-2xl border-2 border-dashed border-[#D9741A]/55 bg-[#D9741A]/[10%] p-6 text-center">
          {/* Ikon peringatan. */}
          <AlertTriangle className="mx-auto h-6 w-6 text-[#D9741A]" aria-hidden="true" />
          {/* Judul sesuai status: "empty" (belum ada skill) atau "unmatched" (ada skill tetapi tidak cocok). */}
          <h2 className="mt-2 text-lg font-bold">
            {/* Judul berbeda: belum ada skill, atau skill ada tetapi tidak cocok. */}
            {built.status === "empty" ? "Skill-mu belum ada di profil" : "Skill-mu belum cocok dengan enam bidang di peta ini"}
          </h2>
          {/* Kalimat penjelasan sesuai status. */}
          <p className="mx-auto mt-1 max-w-md text-sm text-foreground/80">
            {/* Penjelasan mengikuti keadaan. */}
            {built.status === "empty"
              // Untuk profil tanpa skill.
              ? "Tambahkan skill di Profil Saya, lalu peta ini akan terisi dari data kamu sendiri."
              // Untuk skill di luar bidang teknologi.
              : "Peta ini dibuat untuk bidang teknologi dan membaca nama skill seperti React, Node, Figma, Docker, SQL, atau Scrum. Bila bidangmu di luar itu, skill-mu tetap tersimpan di profil dan dipakai untuk melamar. Hanya petanya yang belum bisa menggambarkannya."}
          </p>
          {/* Tautan ke /profile untuk menambah skill. */}
          <Link to="/profile" className="mt-4 inline-flex min-h-11 items-center justify-center rounded-xl bg-[#0A5BE0] px-6 text-sm font-semibold text-white hover:opacity-90">
            {/* Tombol menuju Profil. */}
            Buka Profil Saya
          </Link>
          {/* Skill yang ada di profil tetap terlihat, jadi halaman tidak kosong walau tidak ada yang cocok dengan enam bidang. */}
          {built.status === "unmatched" && <UnmatchedSkills skills={built.unmatched} className="mt-6 text-left" />}
        </div>
      // Bila ada data: tampilkan grafik dan rincian.
      ) : (
        // Keadaan ada data: fragment kosong <> pembungkus.
        <>
          {/* Catatan mode demo hanya saat `demo` benar. */}
          {demo && (
            // Peringatan mode demo.
            <div role="note" className="mb-6 flex items-center gap-3 rounded-2xl border-2 border-dashed border-[#D9741A]/55 bg-[#D9741A]/[10%] p-4">
              {/* Ikon. */}
              <AlertTriangle className="h-5 w-5 text-[#D9741A] shrink-0" aria-hidden="true" />
              {/* Teks: angka hanya contoh. */}
              <p className="text-sm text-foreground/80">Mode demo: angka di bawah adalah contoh, bukan datamu.</p>
            </div>
          )}

          {/* Kotak info bahwa garis putus-putus hanya patokan perkiraan. */}
          <div className="mb-6 flex items-start gap-3 rounded-2xl border-2 border-neutral-200 bg-neutral-50 p-4">
            {/* Ikon info. */}
            <Info className="mt-0.5 h-5 w-5 shrink-0 text-neutral-500" aria-hidden="true" />
            {/* Paragraf kejujuran data. */}
            <p className="text-sm text-neutral-700">
              {/* Patokan adalah angka tetap perkiraan, bukan data pasar. Penting dijawab jujur bila ditanya penguji. */}
              Garis putus-putus adalah patokan perkiraan yang tetap untuk tiap bidang. Angkanya tidak dihitung dari data lowongan atau survei pasar, jadi pakai sebagai gambaran kasar saja.
            </p>
          </div>

          {/* Grid dua kolom di layar lebar. */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
            {/* Kolom kiri: radar dan tabel (di ponsel tampil setelah wawasan lewat `order-2`). */}
            <div className="lg:col-span-6 flex flex-col items-center order-2 lg:order-1">
              {/* Gambar radar SVG. */}
              <RadarScene data={data} />
              {/* Tabel angka tiap bidang (aksesibilitas). */}
              <RadarTable data={data} />
            </div>
            {/* Kolom kanan: wawasan bidang tertinggal (di ponsel tampil lebih dulu lewat `order-1`). */}
            <div className="lg:col-span-6 flex flex-col justify-center order-1 lg:order-2">
              {/* Daftar bidang yang perlu diperkuat. */}
              <ActionableInsights data={data} />
            </div>
          </div>
          {/* Skill di luar enam bidang, tidak ditampilkan di mode demo. */}
          {!demo && <UnmatchedSkills skills={built.unmatched} className="mt-10" />}
        </>
      )}
    </AppShell>
  );
}

/**
 * UnmatchedSkills : daftar skill di profil yang tidak cocok dengan satu pun dari enam bidang.
 *
 * Props: `skills` (baris user_skills yang tidak terpakai) dan `className` (opsional, bawaan string kosong, untuk
 * jarak dari pemanggil).
 * Mengembalikan: <section> berisi judul, penjelasan, dan "pil" nama skill (dengan tingkat "(n/5)" bila ada), atau
 * null (tidak menggambar apa pun) bila setelah dibersihkan tidak ada nama yang tersisa.
 * Langkah: unmatchedSkillLabels(skills) membuang nama kosong dan duplikat (huruf besar-kecil diabaikan) lalu
 * menambah tingkat bila bilangan bulat 1-5.
 * Efek samping: tidak ada.
 * Kalau diubah: mengganti `return null` agar tetap menggambar section membuat kotak kosong muncul.
 */
/** Skill profil yang tidak masuk ke satu pun dari enam bidang: tidak ikut grafik, tetapi tetap ditampilkan. */
function UnmatchedSkills({ skills, className = "" }: { skills: UserSkillRow[]; className?: string }) {
  // Daftar nama skill di luar enam bidang (tanpa duplikat).
  const labels = unmatchedSkillLabels(skills);
  // Tidak ada: tidak menggambar apa pun (`null`).
  if (labels.length === 0) return null;
  // Kembalikan bagian daftar skill.
  return (
    // Bagian skill di luar enam bidang (`aria-labelledby` menghubungkan ke judul).
    <section aria-labelledby="skill-luar-bidang" className={`rounded-2xl border-2 border-neutral-200 bg-white p-5 ${className}`}>
      {/* Judul. */}
      <h2 id="skill-luar-bidang" className="text-lg font-bold">{UNMATCHED_SECTION_TITLE}</h2>
      {/* Penjelasan. */}
      <p className="mt-1 text-sm text-neutral-700">{UNMATCHED_SECTION_TEXT}</p>
      {/* Daftar berupa label. */}
      <ul className="mt-3 flex flex-wrap gap-2" aria-label={UNMATCHED_SECTION_TITLE}>
        {/* Satu <li> untuk tiap nama skill. */}
        {labels.map((label) => (
          // Satu label per skill.
          <li key={label} className="rounded-full border-2 border-neutral-200 bg-neutral-50 px-3 py-1 text-sm font-medium text-neutral-800">{label}</li>
        ))}
      </ul>
    </section>
  );
}

/**
 * RadarScene : menggambar grafik radar sebagai satu elemen <svg>.
 *
 * Props: `data` (SkillAxis[], enam bidang). Mengembalikan JSX berisi <svg> dengan lapisan, dari bawah ke atas:
 *   1. jaring laba-laba: lima cincin poligon pada level 20, 40, 60, 80, 100 (garis putus-putus, kecuali 100);
 *   2. jari-jari: garis dari pusat ke ujung tiap sumbu (nilai 100);
 *   3. poligon patokan (abu-abu, garis putus-putus);
 *   4. poligon skill pengguna (biru), baru muncul sesudah `isLoaded` supaya animasi menggambar jalan;
 *   5. penanda selisih: garis oranye dari titik pengguna ke titik patokan pada bidang yang tertinggal lebih dari
 *      10 poin (aturan yang sama dengan findGaps);
 *   6. titik dan label tiap bidang: lingkaran kecil abu-abu (patokan), lingkaran biru (pengguna), nama bidang
 *      dan teks "skill% / patokan%". Label diletakkan pada jarak 120% dari pusat (di luar cincin terluar).
 * Aksesibilitas: <svg role="img" aria-label=...> dengan ringkasan dari describeRadar; tabel angka tersedia di
 * RadarTable. Animasi (animate-srSlideUp, srFadeIn, srFloat, srPopNode, srUserPath) didefinisikan di src/styles.css.
 * Efek samping: satu timer 100 milidetik.
 * Kalau diubah: menghapus `isLoaded` membuat poligon pengguna dan penanda selisih langsung tampil tanpa animasi
 * tertunda.
 */
function RadarScene({ data }: { data: SkillAxis[] }) {
  // isLoaded: false saat awal; berubah true setelah 100 ms untuk memicu animasi poligon dan penanda selisih.
  // `isLoaded` benar 100 ms setelah tampil untuk memicu animasi poligon dan penanda.
  const [isLoaded, setIsLoaded] = useState(false);
  // useEffect dengan dependensi `[]` = jalan sekali saat komponen muncul: pasang timer 100 ms yang menyalakan isLoaded.
  // Fungsi yang dikembalikan (`return () => clearTimeout(t)`) adalah pembersih: dijalankan saat komponen dilepas
  // supaya timer tidak mengubah state komponen yang sudah tidak ada.
  // Pasang pewaktu 100 ms sekali saat komponen muncul; pembersih membatalkannya bila komponen dibongkar lebih awal.
  useEffect(() => { const t = setTimeout(() => setIsLoaded(true), 100); return () => clearTimeout(t); }, []);

  // Atribut `d` untuk poligon skill pengguna dan poligon patokan (lihat polyPath).
  // Atribut `d` poligon skill pengguna.
  const userPath = polyPath(data, "userLevel");
  // Atribut `d` poligon patokan.
  const marketPath = polyPath(data, "marketDemand");

  // Susunan tampilan (JSX): tiga <div> pembungkus untuk animasi (muncul geser naik, memudar, melayang pelan), lalu
  // <svg viewBox="0 0 400 400"> dengan lima lapisan yang dijelaskan di komentar atas fungsi. Di dalam JSX, `.map()`
  // membuat satu elemen per bidang. Rumus perataan label: bila titik label di kanan pusat (x > CENTER+10) teks
  // rata kiri (anchor "start", geser +10); bila di kiri (x < CENTER-10) rata kanan ("end", geser -10); bila hampir
  // di tengah (sumbu atas dan bawah) teks di tengah ("middle"). Titik kecil di tengah (<div> abu-abu) hanya hiasan.
  return (
    // Pembungkus animasi: geser naik.
    <div className="relative w-full max-w-xl aspect-square flex items-center justify-center opacity-0 animate-srSlideUp">
      {/* Pembungkus animasi: memudar masuk. */}
      <div className="relative w-full h-full max-w-[400px] max-h-[400px] opacity-0 animate-srFadeIn">
        {/* Pembungkus animasi: melayang. */}
        <div className="w-full h-full animate-srFloat">
          {/* Kanvas SVG radar (`role="img"` dan `aria-label` memberi ringkasan teks untuk pembaca layar). */}
          {/* viewBox: Ukuran bidang gambar. */}
          {/* role: Dianggap satu gambar oleh pembaca layar. */}
          {/* aria-label: Uraian isi grafik sebagai teks. */}
          {/* className: Kelas tampilan. */}
          <svg
            viewBox={`0 0 ${SVG_SIZE} ${SVG_SIZE}`}
            role="img"
            aria-label={`Grafik radar skill. ${describeRadar(data)}.`}
            className="w-full h-full relative z-20 overflow-visible"
          >
            {/* jaring laba-laba */}
            {/* Jaring laba-laba: lima poligon pada level 20, 40, 60, 80, dan 100. */}
            {[20, 40, 60, 80, 100].map((level) => (
              // Satu cincin per tingkat (20 sampai 100 persen).
              <path key={level} d={polyPath(data, null, level)} fill="none" stroke={level === 100 ? "#d4d4d4" : "#e5e5e5"} strokeWidth={level === 100 ? 1.5 : 1} strokeDasharray={level !== 100 ? "4 4" : "none"} />
            ))}
            {/* jari-jari */}
            {/* Jari-jari dari pusat ke tiap sumbu. */}
            {data.map((_, i) => { const e = coord(100, i, data.length); return <line key={i} x1={CENTER} y1={CENTER} x2={e.x} y2={e.y} stroke="#d4d4d4" strokeWidth="1" strokeLinecap="round" />; })}
            {/* poligon patokan */}
            {/* Poligon patokan: garis putus-putus abu-abu. */}
            <path d={marketPath} fill="rgba(0,0,0,0.02)" stroke="#a3a3a3" strokeWidth="1.5" strokeDasharray="6 4" />
            {/* poligon skill pengguna */}
            {/* Poligon skill pengguna: biru, digambar setelah `isLoaded`. */}
            {isLoaded && <path d={userPath} fill="rgba(10,91,224,0.22)" stroke="#0A5BE0" strokeWidth="3.5" strokeLinejoin="round" className="sr-path-draw animate-srUserPath" />}
            {/* penanda selisih */}
            {/* Garis selisih oranye untuk bidang yang tertinggal lebih dari 10 poin. */}
            {isLoaded && data.map((s, i) => {
              // Lewati bidang yang selisihnya 10 poin atau kurang.
              if (s.marketDemand <= s.userLevel + 10) return null;
              // Koordinat titik patokan (`m`) dan titik skill pengguna (`u`).
              // Titik patokan untuk bidang ini.
              const m = coord(s.marketDemand, i, data.length), u = coord(s.userLevel, i, data.length);
              // Garis oranye yang menunjukkan selisih antara skill pengguna dan patokan.
              return <line key={`gap-${i}`} x1={u.x} y1={u.y} x2={m.x} y2={m.y} stroke="#D9741A" strokeWidth="2.5" strokeLinecap="round" className="opacity-0 animate-srFadeIn" style={{ animationDelay: `${i * 200 + 500}ms` }} />;
            })}
            {/* titik dan label */}
            {/* Titik dan label untuk tiap bidang. */}
            {data.map((s, i) => {
              // Koordinat patokan, skill pengguna, dan posisi label (di radius 120).
              const m = coord(s.marketDemand, i, data.length), u = coord(s.userLevel, i, data.length), lp = coord(120, i, data.length);
              // Bidang tertinggal bila patokan lebih dari 10 poin di atas skill.
              const isGap = s.marketDemand > s.userLevel + 10;
              // Perataan teks label awal di tengah dan tanpa geser.
              let anchor: "middle" | "start" | "end" = "middle"; let xo = 0;
              // Label di kanan pusat rata kiri (geser +10); di kiri pusat rata kanan (geser -10).
              if (lp.x > CENTER + 10) { anchor = "start"; xo = 10; } else if (lp.x < CENTER - 10) { anchor = "end"; xo = -10; }
              // Kembalikan kelompok SVG satu bidang.
              return (
                // Kelompok animasi muncul dengan jeda bertahap per bidang.
                <g key={`node-${i}`} className="opacity-0 animate-srPopNode" style={{ animationDelay: `${i * 200 + 100}ms`, transformBox: "fill-box", transformOrigin: "center" }}>
                  {/* Titik patokan (lingkaran abu-abu kecil). */}
                  <circle cx={m.x} cy={m.y} r="3" fill="#fff" stroke="#a3a3a3" strokeWidth="1.5" />
                  {/* Titik skill pengguna (lingkaran biru lebih besar). */}
                  <circle cx={u.x} cy={u.y} r="5" fill="#fff" stroke="#0A5BE0" strokeWidth="2.5" />
                  {/* Nama bidang. */}
                  <text x={lp.x + xo} y={lp.y} textAnchor={anchor} alignmentBaseline="middle" className={`font-display text-[13px] font-bold ${isGap ? "fill-[#B45A0E]" : "fill-neutral-800"}`}>{s.name}</text>
                  {/* Angka skill dan patokan dalam persen. */}
                  <text x={lp.x + xo} y={lp.y + 15} textAnchor={anchor} className="font-mono text-xs fill-neutral-600 font-bold">{s.userLevel}% / {s.marketDemand}%</text>
                </g>
              );
            })}
          </svg>
          {/* Titik kecil di pusat radar (dekoratif). */}
          <div aria-hidden="true" className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 bg-neutral-200 rounded-full z-10 shadow-inner" />
        </div>
      </div>
    </div>
  );
}

/**
 * RadarTable : tabel angka tiap bidang di dalam <details> (dapat dilipat), sebagai alternatif grafik bagi pembaca
 * layar dan siapa pun yang sulit membaca grafik.
 *
 * Props: `data` (SkillAxis[]). Mengembalikan JSX: <details> dengan <summary> "Lihat angka tiap bidang" dan tabel
 * tiga kolom (Bidang, Skill kamu, Patokan). Pada kolom Bidang ditampilkan "dari N skill: ..." bila bidang itu
 * punya skill yang cocok, dengan peringatan bila baru satu skill. `<caption className="sr-only">` hanya terlihat
 * oleh pembaca layar.
 * Efek samping: tidak ada.
 */
/** Angka tiap bidang dalam bentuk tabel: dibaca pembaca layar dan membantu siapa pun yang sulit membaca grafik. */
// Komponen tabel angka; menerima data bidang.
function RadarTable({ data }: { data: SkillAxis[] }) {
  // Tabel versi teks dari grafik yang sama.
  return (
    // Elemen <details>: lipat dan buka bawaan peramban tanpa JavaScript.
    <details className="mt-4 w-full max-w-md rounded-xl border-2 border-neutral-200 bg-white p-3">
      {/* Judul yang bisa diklik untuk membuka tabel. */}
      <summary className="min-h-11 cursor-pointer text-sm font-semibold leading-[2.75rem] md:leading-normal">Lihat angka tiap bidang</summary>
      {/* Tabel angka. */}
      <table className="mt-2 w-full text-sm">
        {/* Keterangan tabel untuk pembaca layar saja. */}
        <caption className="sr-only">Skill kamu dan patokan perkiraan per bidang, dalam persen</caption>
        {/* Kepala tabel. */}
        {/* Kepala tabel. */}
        <thead>
          {/* Baris judul. */}
          <tr className="text-left text-neutral-600">
            {/* Kolom bidang. */}
            <th scope="col" className="py-1 pr-2 font-semibold">Bidang</th>
            {/* Kolom nilai pengguna. */}
            <th scope="col" className="py-1 pr-2 font-semibold">Skill kamu</th>
            {/* Kolom patokan. */}
            <th scope="col" className="py-1 font-semibold">Patokan</th>
          </tr>
        </thead>
        {/* Badan tabel. */}
        <tbody>
          {/* Satu baris untuk tiap bidang. */}
          {data.map((d) => (
            // Baris bidang; `key` memakai id bidang.
            <tr key={d.id} className="border-t border-neutral-100">
              {/* Sel nama bidang beserta skill yang cocok. */}
              {/* Nama bidang sebagai judul baris. */}
              <th scope="row" className="py-1.5 pr-2 text-left font-medium align-top">
                {/* Teks nama. */}
                <span>{d.name}</span>
                {/* Daftar skill yang terbaca hanya bila ada. */}
                {d.matchedSkills && d.matchedSkills.length > 0 && (
                  // Rincian skill yang dihitung.
                  <span className="block text-xs font-normal text-neutral-500">
                    {/* Jumlah dan nama skill. */}
                    dari {d.matchedSkills.length} skill: {d.matchedSkills.join(", ")}
                    {/* Peringatan bila baru satu skill. */}
                    {d.matchedSkills.length === 1 ? " (baru 1 skill, belum mencerminkan seluruh bidang)" : ""}
                  </span>
                )}
              </th>
              {/* Sel angka skill pengguna. */}
              <td className="py-1.5 pr-2 font-mono align-top">{d.userLevel}%</td>
              {/* Sel angka patokan. */}
              <td className="py-1.5 font-mono align-top">{d.marketDemand}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/**
 * AXIS_GUIDANCE : saran satu kalimat per bidang yang tertinggal. Kunci = nama bidang persis seperti di daftar AXES
 * (src/lib/skillRadar.ts). Tipe `Record<string, string>` = objek dengan kunci teks bebas dan nilai teks, seperti
 * array asosiatif PHP.
 * Dipakai di ActionableInsights: `AXIS_GUIDANCE[gap.name] ?? "..."`; operator `??` memakai teks cadangan bila
 * kunci tidak ada (misalnya nama bidang baru ditambahkan ke AXES tetapi lupa di sini).
 * Kalau diubah: mengganti kunci (misalnya "UI/UX") tanpa mengganti nama di AXES membuat saran jatuh ke teks cadangan.
 */
const AXIS_GUIDANCE: Record<string, string> = {
  // Saran untuk bidang Frontend. Saran ini teks tetap, bukan dari AI.
  Frontend: "Perkuat React/TypeScript, aksesibilitas UI, atau manajemen state lewat proyek antarmuka nyata lalu tambahkan di profil.",
  // Backend.
  Backend: "Latih perancangan API, autentikasi, serta basis data server lewat layanan kecil lalu catat skill-nya di profil.",
  // UI/UX.
  "UI/UX": "Tambahkan pengalaman riset pengguna, wireframe, atau desain sistem di Figma agar posisi produk lebih kuat.",
  // Cloud/DevOps.
  "Cloud/DevOps": "Bangun alur deploy otomatis, kontainer Docker, atau pengelolaan cloud sederhana sebagai bukti praktik.",
  // Data/AI.
  "Data/AI": "Perdalam kueri SQL, olah data, atau integrasi model AI terstruktur lewat studi kasus portofolio.",
  // Soft skill.
  "Agile/Soft": "Tonjolkan pengalaman kolaborasi tim, kepemimpinan proyek, atau presentasi kerja pada profil dan pencapaianmu.",
};

/**
 * ActionableInsights : kartu "Selisih dengan patokan" di kolom kanan.
 *
 * Props: `data` (SkillAxis[]). Mengembalikan JSX: judul "N bidang perlu diperkuat" (atau "Skill-mu sudah di atas
 * patokan"), lalu satu kartu per bidang tertinggal: nama, angka skill vs patokan, selisih (`diff = patokan - skill`),
 * daftar skill yang terbaca, saran dari AXIS_GUIDANCE, dan tautan "Tambah skill di Profil" ke /profile.
 * Langkah: findGaps(data) menyaring bidang dengan marketDemand > userLevel + 10 dan mengurutkannya dari selisih
 * terbesar (`.sort` dengan pembanding selisih: hasil negatif menaruh `a` lebih dulu).
 * `style={{ animationDelay: ... }}` membuat kartu muncul bergantian (500 ms + 200 ms per nomor kartu).
 * Efek samping: tidak ada.
 * Kalau diubah: mengganti angka 10 pada findGaps (src/lib/skillRadar.ts) mengubah bidang mana yang dianggap
 * tertinggal; nilai itu juga dipakai di RadarScene (penanda selisih) sehingga keduanya harus diubah bersama.
 */
function ActionableInsights({ data }: { data: SkillAxis[] }) {
  // Daftar bidang tertinggal, terurut dari selisih terbesar.
  // Daftar bidang tertinggal terurut dari selisih terbesar (fungsi murni `findGaps`).
  const gaps = findGaps(data);

  // Kembalikan daftar kartu selisih.
  return (
    // Pembungkus kolom wawasan.
    <div className="w-full flex flex-col gap-6">
      {/* Kepala wawasan dengan animasi masuk. */}
      <div className="opacity-0 animate-srSlideUp" style={{ animationDelay: "300ms" }}>
        {/* Lencana "Selisih dengan patokan". */}
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-orange-100 border-2 border-[#D9741A]/45 text-[#9a4a0a] text-xs font-bold shadow-sm mb-3">
          {/* Label bagian. */}
          <Activity className="w-3.5 h-3.5" aria-hidden="true" /> Selisih dengan patokan
        </div>
        {/* Judul: jumlah bidang yang perlu diperkuat atau pesan bahwa skill sudah di atas patokan. */}
        <h2 className="font-display text-2xl md:text-3xl font-bold text-neutral-900 leading-tight">
          {/* Judul menyebut jumlah bidang yang perlu diperkuat. */}
          {gaps.length > 0 ? `${gaps.length} bidang perlu diperkuat` : "Skill-mu sudah di atas patokan"}
        </h2>
        {/* Penjelasan bahwa selisih lebih dari 10 poin hanya petunjuk, bukan penilaian resmi. */}
        <p className="font-sans text-sm text-neutral-600 mt-2 leading-relaxed">
          {/* Ambang selisih 10 poin. */}
          Bidang berikut punya selisih lebih dari 10 poin dari patokan perkiraan. Selisih ini hanya petunjuk, bukan penilaian resmi.
        </p>
      </div>

      {/* Daftar kartu bidang tertinggal. */}
      <div className="flex flex-col gap-4">
        {/* Satu kartu untuk tiap bidang tertinggal. */}
        {gaps.map((gap, index) => {
          // Selisih poin (patokan dikurangi skill).
          // Selisih = patokan dikurangi nilai pengguna.
          const diff = gap.marketDemand - gap.userLevel;
          // Kembalikan satu kartu.
          return (
            // Kartu satu bidang.
            <div key={gap.id} className="bg-white border-2 border-neutral-300 rounded-[1.5rem] p-5 shadow-sm opacity-0 animate-srSlideUp" style={{ animationDelay: `${500 + index * 200}ms` }}>
              {/* Nama bidang. */}
              <h3 className="font-display font-bold text-neutral-900 text-lg">{gap.name}</h3>
              {/* Teks angka skill dan patokan. */}
              <p className="mt-1 text-sm text-neutral-600">
                {/* Nilai pengguna. */}
                Skill kamu <span className="font-mono font-bold text-neutral-800">{gap.userLevel}%</span>, patokan{" "}
                {/* Nilai patokan. */}
                <span className="font-mono font-bold text-neutral-800">{gap.marketDemand}%</span>.{" "}
                {/* Selisihnya. */}
                <span className="font-bold text-[#B45A0E]">Selisih {diff} poin</span>
              </p>
              {/* Daftar skill yang terbaca hanya bila ada. */}
              {gap.matchedSkills && gap.matchedSkills.length > 0 && (
                <p className="mt-1 text-xs text-neutral-500">
                  {/* Skill yang terbaca untuk bidang ini. */}
                  Terbaca dari {gap.matchedSkills.length} skill di profil: {gap.matchedSkills.join(", ")}
                  {/* Catatan bila hanya satu. */}
                  {gap.matchedSkills.length === 1 ? " (baru 1 skill)" : ""}
                </p>
              )}
              {/* Baris saran belajar dan tautan. */}
              <div className="mt-4 pt-4 border-t border-neutral-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                {/* Baris saran. */}
                <div className="flex items-center gap-3">
                  {/* Kotak ikon. */}
                  <div className="w-10 h-10 bg-blue-50 text-[#0A5BE0] rounded-xl flex items-center justify-center shrink-0">
                    {/* Ikon buku. */}
                    <BookOpen className="w-5 h-5" aria-hidden="true" />
                  </div>
                  {/* Teks saran dari AXIS_GUIDANCE. */}
                  <p className="text-sm text-neutral-700">
                    {/* Saran dari kamus `AXIS_GUIDANCE` per nama bidang; teks umum bila bidangnya tidak ada. */}
                    {AXIS_GUIDANCE[gap.name] ?? "Pelajari bidang ini lewat proyek latihan pilihanmu, lalu catat hasilnya di profil."}
                  </p>
                </div>
                {/* Tautan ke /profile untuk menambah skill. */}
                <Link to="/profile" className="shrink-0 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-bold text-[#0A5BE0] hover:underline">
                  {/* Tautan menambah skill. */}
                  Tambah skill di Profil <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
              </div>
            </div>
          );
        })}
        {/* Bila tidak ada bidang tertinggal tampilkan pesan positif. */}
        {gaps.length === 0 && (
          // Pesan bila tidak ada selisih.
          <div className="glass rounded-3xl p-6 text-center text-sm text-[#146B3D] font-medium">Skill-mu sudah berada di atas patokan perkiraan di semua bidang.</div>
        )}
      </div>
    </div>
  );
}

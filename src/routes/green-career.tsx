/**
 * src/routes/green-career.tsx : halaman KARIER HIJAU (URL /green-career).
 *
 * PERAN FILE
 * Halaman ini menampilkan lowongan di bidang lingkungan/keberlanjutan, menunjukkan seberapa cocok tiap lowongan
 * dengan skill di profil pengguna, lalu menawarkan ASESMEN KESIAPAN: pengguna menjawab soal (pilihan ganda dan esai
 * singkat) yang dibuat AI untuk lowongan itu, jawabannya dinilai AI, dan hasilnya (skor 0-100, kekuatan, celah, saran
 * pengembangan) ditampilkan. Asesmen opsional dan TIDAK mengirim lamaran apa pun. Satu file memuat satu halaman dengan empat
 * "layar" yang bergantian lewat state `view`: list (daftar kartu), questions (soal), analyzing (menunggu AI), result.
 *
 * ROUTING BERBASIS FILE (TanStack Router)
 * Nama file green-career.tsx otomatis menjadi URL /green-career (plugin TanStackRouterVite menulis daftar rute ke
 * src/routeTree.gen.ts). Mirip satu baris routes/web.php di Laravel yang dilindungi middleware 'auth', tetapi daftar
 * rutenya dibuat otomatis dari nama file.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil dari: menu samping "Karier Hijau" (src/lib/navItems.ts, digambar oleh src/components/app/AppShell.tsx),
 * kartu pintasan di src/routes/dashboard.tsx, dan satu tautan "Green Career" di src/routes/index.tsx (beranda).
 * Memanggil:
 *   - src/services/greenCareerService.ts : listGreenJobs (SELECT dari tabel jobs), listCompletedAssessments (SELECT dari
 *     green_career_assessments), startAssessment dan submitAssessment (memanggil Supabase Edge Function
 *     `green-career-assessment` lewat supabase.functions.invoke; fungsi inilah yang membuat soal dan menilai dengan AI
 *     di sisi server, menyimpan baris asesmen, dan menegakkan batas laju). Lihat
 *     supabase/functions/green-career-assessment/index.ts.
 *   - src/services/profileService.ts getSkillSource (membaca user_skills dan work_experiences) untuk skor kecocokan,
 *     dihitung oleh src/lib/greenMatch.ts dan src/lib/matchScore.ts.
 *   - src/lib/greenCareerUi.ts (teks kotak pemberitahuan), src/lib/manualSubmit.ts safeJobUrl (tautan aman),
 *     src/components/ErrorState.tsx dan komponen Dialog (src/components/ui/dialog.tsx).
 * Tidak memanggil backend Fastify dan tidak menyentuh worker.
 * Analogi Laravel: satu halaman dengan beberapa langkah (wizard) di sisi browser; "controller"-nya adalah Edge
 * Function yang dipanggil lewat HTTP, dan data riwayat disimpan di tabel green_career_assessments.
 *
 * DAFTAR ISI
 *   - Route                       : rute /green-career (penjaga login, judul tab).
 *   - MIN_TEXT_ANSWER_CHARS       : batas minimal 20 karakter untuk jawaban esai.
 *   - draftKey / readSavedDraft / writeSavedDraft / clearSavedDraft : simpan draf jawaban di sessionStorage.
 *   - View                        : tipe empat layar.
 *   - GreenCareerPage             : komponen utama (state, pemuatan data, mesin layar).
 *   - JobCard / MatchBlock        : kartu lowongan dan blok skor kecocokan.
 *   - ECO_PATHS / ECO_DELAYS / ECO_NODES / NeuralEcoHeader : header hiasan berupa pohon neural SVG.
 *   - QuestionsView               : layar soal.
 *   - AnalyzingDiorama            : layar tunggu animasi.
 *   - ResultView / FeedbackCard   : layar hasil.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa soal dan penilaian tidak dibuat di browser?
 *   J: Kunci API model AI harus rahasia, jadi panggilan AI dilakukan di Edge Function (server). Fungsi itu juga
 *      memeriksa pengguna lewat token, membatasi laju (5 per jam, 15 per hari per pengguna), dan menulis skor memakai
 *      service role sehingga skor tidak bisa dipalsukan dari browser.
 *   T: Dari mana skor "Kecocokan dengan profilmu"?
 *   J: Dihitung di browser per pengguna: irisan skill di profil (user_skills dan work_experiences.skills_used) dengan
 *      skill yang disebut lowongan (greenMatchView -> computeMatch). Bukan kolom skor bawaan tabel jobs karena kolom itu
 *      satu angka global untuk semua pengguna.
 *   T: Apa arti status "ready"?
 *   J: Skor kesiapan minimal 70, ditentukan di Edge Function (READY_THRESHOLD). Di bawah itu statusnya
 *      "needs_development", yaitu jalur pengembangan, bukan penolakan.
 *   T: Kalau pengguna menutup halaman sebelum menekan kirim, apa yang terjadi?
 *   J: Baris asesmen sudah ada di database dengan status "interviewing" (dibuat saat soal dibuat) dan tanpa skor.
 *      Baris itu tidak tampil sebagai hasil karena listCompletedAssessments hanya membaca status "ready" dan
 *      "needs_development", tetapi tetap ikut terhitung dalam batas laju per jam dan per hari.
 *   T: Apakah bilah di layar "AI sedang menilai" menunjukkan kemajuan asli?
 *   J: Tidak. Itu hanya penanda sedang bekerja yang naik tiap 450 ms dan berhenti di 95 persen.
 */

// createFileRoute = pembuat definisi rute; redirect = objek pengalihan yang dilempar dari beforeLoad; Link = tautan
// internal SPA tanpa muat ulang penuh.
import { createFileRoute, redirect, Link } from "@tanstack/react-router";
// useState = "variabel" komponen; kalau nilainya diganti lewat setter, layar digambar ulang.
// useEffect = kode yang jalan SESUDAH layar digambar dan dijalankan ulang bila dependensinya berubah.
// useMemo = menyimpan hasil hitungan agar tidak dihitung ulang selama dependensinya tetap.
// useRef = kotak penyimpan yang nilainya bisa diubah tanpa memicu gambar ulang (dipakai sebagai penanda sinkron).
import { useEffect, useMemo, useRef, useState } from "react";
// supabase = klien supabase-js. Di file ini hanya dipakai membaca sesi/pengguna (supabase.auth).
import { supabase } from "@/lib/supabase";
// Kerangka halaman aplikasi (menu navigasi + area isi). Mirip layout Blade yang di-@extends.
import AppShell from "@/components/app/AppShell";
// greenCareerService = objek berisi method akses data (lowongan hijau, mulai/kirim asesmen, hasil lama).
// Tipe `GreenJob`, `AssessmentQuestion`, `AssessmentResult` = bentuk data (import `type` hanya ada saat kompilasi).
import {
  // Layanan data karier hijau dan tipe data lowongan, soal, serta hasil asesmen.
  greenCareerService, type GreenJob, type AssessmentQuestion, type AssessmentResult,
// Dari src/services/greenCareerService.
} from "@/services/greenCareerService";
// lucide-react = pustaka ikon SVG berupa komponen React (<Leaf />, <Bot />, dst.).
import {
  // Ikon daun, spinner, panah, peringatan, perisai, gedung, dan robot.
  Leaf, Loader2, ArrowLeft, ArrowRight, AlertCircle, Shield, Building2, Bot,
  // Ikon centang, kirim, topi wisuda, grafik, tautan luar, dan tas kerja.
  CheckCircle2, Send, GraduationCap, TrendingUp, ExternalLink, Briefcase,
// Semuanya dari pustaka lucide-react.
} from "lucide-react";
// describeError = ubah galat mentah (jaringan, RLS, token kedaluwarsa, dst.) menjadi kalimat Indonesia yang ramah.
import { describeError } from "@/lib/authErrors";
// safeJobUrl = hanya mengembalikan alamat http(s); alamat lain (javascript:, data:, kosong) menjadi null.
import { safeJobUrl } from "@/lib/manualSubmit";
// isMockMode = flag mode demo (VITE_MOCK_MODE=true) dari src/lib/appConfig.ts.
import { isMockMode } from "@/lib/appConfig";
// profileSkillList = gabungkan nama skill dari user_skills dan work_experiences.skills_used jadi satu daftar tanpa
// duplikat. sortByMatch = urutkan daftar menurut skor (tertinggi dulu, tanpa skor di akhir, urutan asal bila sama).
import { profileSkillList, sortByMatch } from "@/lib/matchScore";
// greenMatchView = tentukan tampilan label kecocokan satu lowongan (skor, profil tanpa skill, dst.);
// `GreenMatchView` = tipe lima keadaan tampilan itu.
import { greenMatchView, type GreenMatchView } from "@/lib/greenMatch";
// greenCareerListNotice(n) = judul dan isi kotak pemberitahuan di atas daftar (beda untuk daftar kosong dan berisi).
import { greenCareerListNotice } from "@/lib/greenCareerUi";
// profileService = akses data profil; di sini hanya getSkillSource (SELECT user_skills dan work_experiences).
import { profileService } from "@/services/profileService";
// Kotak galat standar dengan tombol "Coba lagi".
import { ErrorState } from "@/components/ErrorState";
// Dialog (pustaka shadcn/ui di atas Radix) = kotak dialog modal; dipakai untuk konfirmasi keluar dari asesmen.
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
// loginSearchWithRedirect = bangun query ?redirect=<alamat sekarang> untuk /login, tervalidasi agar tidak jadi open redirect.
import { loginSearchWithRedirect } from "@/lib/authRedirect";

/**
 * Route : definisi rute /green-career.
 *
 * Opsi: beforeLoad (penjaga login), head (judul tab), component (GreenCareerPage). String path di
 * `createFileRoute` harus sama dengan nama file. Efek samping saat modul dimuat: tidak ada.
 * Kalau diubah: menghapus beforeLoad membuat halaman terbuka tanpa login; data tetap dijaga RLS dan Edge Function
 * (yang menolak token tidak sah), tetapi pengguna anonim melihat kerangka halaman dan galat.
 */
export const Route = createFileRoute("/green-career")({
  // beforeLoad: jalan SEBELUM komponen dirender (mirip middleware 'auth' Laravel). `{ location }` = destructuring
  // argumen: lokasi saat ini. Mode demo -> lolos. Selain itu supabase.auth.getSession() membaca sesi tersimpan di browser
  // ({ data: { session } }); tanpa sesi, `throw redirect(...)` mengalihkan ke /login?redirect=<halaman ini>.
  /**
   * `beforeLoad` menerima argumen `{ location }` (alamat yang sedang dibuka) dan jalan sebelum komponen digambar.
   */
  beforeLoad: async ({ location }) => {
    // Mode demo: lewati pemeriksaan sesi.
    if (isMockMode()) return;
    // Baca sesi login tersimpan; destructuring bersarang mengambil `data.session`.
    const { data: { session } } = await supabase.auth.getSession();
    /**
     * Belum login: lempar pengalihan ke /login dengan `?redirect=<halaman ini>` agar setelah login pengguna kembali ke sini.
     * Kalau diubah: bila baris ini dihapus, pengunjung tanpa sesi bisa membuka halaman; query ke tabel tetap dilindungi RLS Postgres, tetapi layar akan penuh galat.
     */
    if (!session) throw redirect({ to: "/login", search: loginSearchWithRedirect(location) });
  },
  // head: judul tab browser.
  head: () => ({ meta: [{ title: "Karier Hijau — Applify" }] }),
  // component: GreenCareerPage digambar saat URL cocok dengan /green-career.
  component: GreenCareerPage,
});

/**
 * MIN_TEXT_ANSWER_CHARS : jawaban esai minimal 20 karakter (setelah dipangkas spasi) agar jawaban satu huruf tidak
 * dikirim ke AI (UX-P7-15). Dipakai oleh allAnswered, penghitung di bawah kotak esai, dan teks bantuan.
 * Kalau diubah: angka ini hanya aturan tampilan di browser; Edge Function punya batas sendiri
 * (mis. MAX_ANSWER_CHARS = 2000 di supabase/functions/_shared/green-assessment.ts), jadi aturan di sini bukan satu-satunya penjaga.
 */
const MIN_TEXT_ANSWER_CHARS = 20;
/**
 * draftKey : kunci penyimpanan draf jawaban di sessionStorage untuk satu asesmen, misalnya
 * "applify:green-draft:<assessmentId>". sessionStorage = penyimpanan browser per tab yang hilang saat tab ditutup.
 * Fungsi panah satu baris: `(id: string) => ...` mengembalikan teks dengan template literal (backtick).
 */
const draftKey = (id: string) => `applify:green-draft:${id}`;

/**
 * readSavedDraft : membaca draf jawaban yang pernah disimpan untuk satu asesmen.
 *
 * Parameter: id = id asesmen. Mengembalikan Record<string, string> = objek { idSoal: teksJawaban }; objek kosong bila
 * tidak ada draf, id kosong, kode berjalan di server (`typeof window === "undefined"`), JSON rusak, atau
 * sessionStorage dilarang.
 * Langkah: ambil teks dari sessionStorage, JSON.parse, lalu pastikan hasilnya objek (bukan null/angka).
 * Efek samping: tidak ada (hanya membaca). Semua galat ditelan (try/catch) supaya halaman tidak crash.
 * Kalau diubah: menghapus pemeriksaan `typeof parsed === "object"` membuat JSON berisi angka/teks ikut dipakai
 * sebagai jawaban dan merusak state.
 */
function readSavedDraft(id: string): Record<string, string> {
  // Penjaga: tanpa id atau di lingkungan tanpa `window` (render server/tes) kembalikan objek kosong.
  if (!id || typeof window === "undefined") return {};
  // Blok `try`: pembacaan sessionStorage dan JSON.parse bisa melempar galat.
  try {
    // Baca teks draf dari sessionStorage (penyimpanan per-tab, hilang saat tab ditutup) dengan kunci per asesmen.
    const raw = window.sessionStorage.getItem(draftKey(id));
    // Belum ada draf tersimpan: kembalikan objek kosong.
    if (!raw) return {};
    // Ubah teks JSON menjadi objek; melempar galat bila teksnya rusak.
    const parsed = JSON.parse(raw);
    // Terima hanya bila hasilnya objek; selain itu (null, angka, string) kembalikan objek kosong.
    return parsed && typeof parsed === "object" ? parsed : {};
  // Isi penyimpanan rusak atau diblokir:
  } catch {
    // Draf rusak atau penyimpanan diblokir: anggap tidak ada draf.
    return {};
  }
}

/**
 * writeSavedDraft : menyimpan draf jawaban satu asesmen ke sessionStorage (JSON.stringify).
 * Parameter: id, answers = objek { idSoal: teks }. Tidak mengembalikan apa-apa. Diam bila tidak ada window atau
 * penyimpanan penuh/diblokir (catch kosong dengan komentar lama).
 * Efek samping: menulis sessionStorage. Dipanggil oleh useEffect di GreenCareerPage setiap jawaban berubah.
 */
function writeSavedDraft(id: string, answers: Record<string, string>): void {
  // Penjaga yang sama dengan `readSavedDraft`: tanpa id atau tanpa `window`, tidak melakukan apa pun.
  if (!id || typeof window === "undefined") return;
  // Blok `try`: sessionStorage bisa melempar galat (mode privat atau kuota penuh).
  try {
    // Simpan jawaban sebagai teks JSON di bawah kunci per asesmen.
    window.sessionStorage.setItem(draftKey(id), JSON.stringify(answers));
  // Penyimpanan penuh atau diblokir diabaikan; draf hanya kenyamanan.
  } catch {
    // abaikan jika sessionStorage dibatasi
  }
}

/**
 * clearSavedDraft : menghapus draf satu asesmen dari sessionStorage. Dipanggil sesudah jawaban berhasil dikirim dan
 * saat pengguna keluar dari asesmen (reset). Galat penyimpanan ditelan.
 */
function clearSavedDraft(id: string): void {
  // Penjaga: tanpa id atau tanpa `window`, tidak melakukan apa pun.
  if (!id || typeof window === "undefined") return;
  // Blok `try`: akses sessionStorage bisa gagal.
  try {
    // Hapus draf asesmen ini dari sessionStorage.
    window.sessionStorage.removeItem(draftKey(id));
  // Gagal menghapus draf juga diabaikan.
  } catch {
    // abaikan
  }
}

/**
 * View : tipe gabungan literal untuk empat layar halaman. Hanya empat nilai ini yang diterima TypeScript.
 * Urutan normal: "list" -> "questions" -> "analyzing" -> "result" -> (reset) "list". Bila penilaian gagal,
 * "analyzing" kembali ke "questions".
 */
type View = "list" | "questions" | "analyzing" | "result";

/**
 * GreenCareerPage : komponen halaman /green-career.
 *
 * Tidak menerima props. Mengembalikan JSX: AppShell berisi kotak galat (bila ada) dan SATU dari empat layar sesuai `view`.
 *
 * Alur kerja:
 *   1. Saat halaman muncul, `load()` memuat tiga hal sekaligus: daftar lowongan hijau, skill profil, dan hasil
 *      asesmen lama pengguna.
 *   2. Pengguna menekan "Ikuti Asesmen" pada kartu -> startAssessment memanggil Edge Function mode "generate"; soal
 *      datang bersama assessmentId, layar berganti ke "questions".
 *   3. Pengguna menjawab; draf disimpan ke sessionStorage tiap berubah; tombol kirim aktif bila semua terjawab.
 *   4. submit memanggil Edge Function mode "score"; layar "analyzing" tampil selama menunggu, lalu "result".
 *   5. Tombol kembali -> reset -> layar "list".
 *
 * Efek samping: panggilan Supabase/Edge Function, tulis dan hapus sessionStorage, ubah state.
 * Kalau diubah: memindahkan penanda `inFlightRef` dari ref ke state membuat klik cepat dua kali bisa lolos
 * (state baru terbaca pada render berikutnya, ref langsung).
 */
function GreenCareerPage() {
  // Layar yang sedang tampil. Tipe generik `useState<View>` membatasi nilainya ke empat kata. Awalnya "list".
  const [view, setView] = useState<View>("list");
  // Daftar lowongan hijau dari tabel jobs (sudah disaring bukti hijau di service).
  const [jobs, setJobs] = useState<GreenJob[]>([]);
  // true selama daftar lowongan dimuat (spinner). Awalnya true karena load() jalan saat halaman muncul.
  const [loading, setLoading] = useState(true);
  // Lowongan yang sedang diikuti asesmennya (atau yang hasilnya sedang dilihat). null bila belum ada.
  const [job, setJob] = useState<GreenJob | null>(null);
  // id baris green_career_assessments untuk asesmen yang sedang berjalan; diterima dari Edge Function saat "generate".
  const [assessmentId, setAssessmentId] = useState("");
  // Soal asesmen yang sedang tampil (dari Edge Function).
  const [questions, setQuestions] = useState<AssessmentQuestion[]>([]);
  // Jawaban pengguna: objek { idSoal: teks }. `Record<string, string>` = objek dengan kunci teks dan nilai teks.
  const [answers, setAnswers] = useState<Record<string, string>>({});
  // Hasil penilaian yang sedang ditampilkan di layar "result".
  const [result, setResult] = useState<AssessmentResult | null>(null);
  // Hasil asesmen lama per lowongan: Map { job_id -> AssessmentResult }. `useState(() => new Map())` memakai fungsi
  // inisialisasi (lazy) supaya Map dibuat sekali saja, bukan setiap render.
  const [completedResults, setCompletedResults] = useState<Map<string, AssessmentResult>>(() => new Map());
  // busy: true selama memulai asesmen; mematikan semua tombol "Ikuti Asesmen" agar tidak jalan bersamaan.
  const [busy, setBusy] = useState(false);
  // busyJobId: id lowongan yang sedang dimulai, supaya hanya kartu itu yang menampilkan "Menyiapkan asesmen...".
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  // inFlightRef: penanda "ada permintaan sedang berjalan". Dipakai `useRef` karena nilainya langsung berlaku (sinkron) dan
  // tidak memicu gambar ulang; state butuh satu putaran render sehingga klik ganda cepat masih bisa lolos.
  const inFlightRef = useRef(false);
  // Pesan galat untuk kotak merah di atas halaman (gagal memulai atau menilai asesmen).
  const [error, setError] = useState("");
  // Kegagalan memuat daftar dipisah dari galat asesmen: daftar gagal berarti layar utama menampilkan "Coba lagi".
  const [loadError, setLoadError] = useState("");
  // Skill profil untuk label "Kecocokan dengan profilmu" (per pengguna, bukan jobs.match_score yang global).
  // null = belum dimuat atau gagal (lihat skillsFailed).
  const [profileSkills, setProfileSkills] = useState<string[] | null>(null);
  // skillsFailed: true bila skill profil gagal dimuat; dibedakan dari "profil memang tanpa skill" (lihat greenMatch.ts).
  const [skillsFailed, setSkillsFailed] = useState(false);

  // Efek pemuatan awal. Dependensi `[]` = jalan SEKALI saat halaman muncul. `load` didefinisikan di bawah dengan
  // `const`, tetapi aman dipakai di sini karena isi efek baru dijalankan sesudah render selesai, ketika `load` sudah ada.
  /**
   * Konsep: `useEffect` dengan `[]` = jalan sekali setelah halaman pertama tampil (setara `mounted()` di Vue atau memanggil query di method `index()` controller).
   * Kalau diubah: mengganti `[]` dengan `[load]` membuat efek jalan tiap render (fungsi `load` dibuat ulang setiap render) sehingga pemuatan berulang tanpa henti; menghapus array membuat hal yang sama.
   */
  useEffect(() => { load(); }, []);

  /**
   * loadProfileSkills : memuat skill profil pengguna untuk skor kecocokan.
   *
   * Tidak ada parameter dan tidak mengembalikan nilai; hasilnya masuk ke state profileSkills / skillsFailed.
   * Langkah:
   *   1. Matikan penanda gagal lama.
   *   2. Mode demo memakai id "mock-user"; mode nyata memanggil supabase.auth.getUser() (Supabase memeriksa token ke
   *      server) dan melempar galat bila tidak ada pengguna.
   *   3. profileService.getSkillSource(userId) menjalankan dua query: SELECT name FROM user_skills WHERE user_id = ?
   *      dan SELECT skills_used FROM work_experiences WHERE user_id = ?. profileSkillList menggabungkan keduanya jadi
   *      daftar tanpa duplikat.
   *   4. Gagal -> profileSkills null dan skillsFailed true; kartu lalu menulis bahwa kecocokan belum bisa dihitung
   *      (bukan "tanpa skill"). Galat dicatat ke console.
   * Efek samping: dua SELECT ke Supabase, ubah state.
   * Kalau diubah: bila catch dihapus, kegagalan membaca skill melempar galat ke load() dan seluruh daftar gagal tampil.
   */
  // Gagal memuat skill bukan berarti "tanpa skill": kartu menulis bahwa kecocokan belum bisa dihitung.
  const loadProfileSkills = async () => {
    // Blok `try`: baca pengguna dan skill bisa gagal; kegagalan ditangkap `catch` di bawah.
    try {
      // Hapus penanda gagal lama sebelum mencoba lagi.
      setSkillsFailed(false);
      // Id cadangan untuk mode demo; di mode asli diganti id pengguna sungguhan.
      let userId = "mock-user";
      // Mode asli: ambil pengguna dari Supabase Auth.
      if (!isMockMode()) {
        // Baca pengguna yang sedang login (data dari token sesi, diverifikasi ke server Auth).
        const { data: { user } } = await supabase.auth.getUser();
        // Tanpa pengguna, lempar galat agar ditangkap `catch`.
        if (!user) throw new Error("Not authenticated");
        // Pakai id pengguna sungguhan untuk membaca skill.
        userId = user.id;
      }
      // Baca skill dari user_skills dan work_experiences lewat profileService, lalu gabung menjadi satu daftar nama tanpa duplikat; simpan ke state.
      setProfileSkills(profileSkillList(await profileService.getSkillSource(userId)));
    // Galat membaca skill profil.
    } catch (err) {
      // Gagal: catat di konsol untuk pengembang (pengguna melihat label "belum bisa dihitung" di kartu).
      console.error("Error loading profile skills:", err);
      // Kosongkan skill; null berarti "belum dimuat atau gagal".
      // null berarti skill tidak diketahui (berbeda dari daftar kosong).
      setProfileSkills(null);
      setSkillsFailed(true);
    }
  };

  /**
   * load : memuat isi layar daftar (lowongan, skill, hasil lama). Dipanggil saat halaman muncul dan oleh tombol
   * "Coba lagi" / "Muat ulang".
   *
   * Langkah:
   *   1. Nyalakan loading dan hapus galat daftar lama.
   *   2. Mulai listCompletedAssessments LEBIH DULU tetapi belum ditunggu (hanya menyimpan Promise-nya). Fungsi itu tidak
   *      pernah melempar galat (gagal baca = Map kosong), jadi aman dibiarkan berjalan di latar.
   *   3. `Promise.all([...])` menjalankan listGreenJobs dan loadProfileSkills BERSAMAAN dan menunggu keduanya;
   *      destructuring `[list]` hanya mengambil hasil pertama (daftar lowongan) karena loadProfileSkills tidak
   *      mengembalikan nilai berguna.
   *   4. Simpan daftar, lalu tunggu Promise langkah 2 dan simpan hasil lama ke state.
   *   5. Galat (hanya dari listGreenJobs) -> loadError berisi pesan Indonesia dari describeError.
   *   6. `finally` mematikan loading apa pun hasilnya.
   * Efek samping: query Supabase dan ubah state.
   * Kalau diubah: memasukkan listCompletedAssessments ke Promise.all tidak mengubah hasil; yang penting kartu tidak
   * bergeser urutannya sesudah tampil, makanya skill dimuat bersama daftar.
   */
  const load = async () => {
    // Blok `try`: pembacaan daftar lowongan dan hasil asesmen bisa gagal.
    try {
      // Nyalakan penanda memuat dan hapus galat daftar lama.
      setLoading(true); setLoadError("");
      // Skill dimuat bersama daftar supaya urutan kartu tidak berpindah setelah tampil; hasil asesmen tersimpan dimuat paralel (BS-07).
      // Mulai pembacaan hasil asesmen lama sekarang (belum ditunggu) agar berjalan bersamaan dengan pembacaan di bawah.
      const persistedPromise = greenCareerService.listCompletedAssessments();
      /**
       * Konsep: `Promise.all` menjalankan beberapa pembacaan bersamaan dan menunggu semuanya selesai; hasil berupa larik berurutan sama dengan urutan inputnya.
       * Padanan SQL `listGreenJobs`: SELECT ... FROM jobs WHERE <bukti hijau terpenuhi> (penyaringan dilakukan di service).
       * Cara lain yang hasilnya sama: `await` satu per satu; lebih lambat karena waktu total menjadi jumlah kedua pembacaan, bukan yang terlama.
       * Kalau diubah: bila salah satu pembacaan gagal, `Promise.all` langsung menolak dan masuk `catch`; `Promise.allSettled` akan membuat halaman tetap tampil dengan data yang berhasil.
       */
      const [list] = await Promise.all([greenCareerService.listGreenJobs(), loadProfileSkills()]);
      // Simpan daftar lowongan hijau ke state.
      setJobs(list);
      // Tunggu pembacaan hasil lama yang tadi dimulai, lalu simpan.
      // Tunggu riwayat asesmen yang diminta lebih dulu (berjalan bersamaan agar cepat).
      setCompletedResults(await persistedPromise);
    } catch (e) {
      // Galat memuat daftar lowongan hijau.
      // Ubah galat teknis menjadi pesan Indonesia dan tampilkan di kotak galat daftar.
      setLoadError(describeError(e, "Daftar lowongan karier hijau belum bisa dimuat."));
    // finally mematikan layar memuat apa pun hasilnya.
    } finally { setLoading(false); }
  };

  // Efek simpan draf. Dependensi `[view, assessmentId, answers]`: jalan setiap salah satunya berubah. Hanya menulis ke
  // sessionStorage bila layar sedang "questions" dan asesmen punya id. Kalau `answers` dikeluarkan dari array,
  // draf tidak ikut tersimpan saat pengguna mengetik.
  useEffect(() => {
    // Simpan draf hanya saat layar soal tampil dan asesmen sudah punya id.
    if (view === "questions" && assessmentId) {
      // Tulis jawaban saat ini ke sessionStorage (dipanggil tiap jawaban berubah).
      writeSavedDraft(assessmentId, answers);
    }
  // Dependensi [view, assessmentId, answers]: tiap jawaban berubah, draf disimpan ke sessionStorage sehingga tidak hilang bila halaman dimuat ulang. Kalau array dikosongkan, hanya keadaan awal yang tersimpan. Cara lain yang hasilnya sama: menyimpan langsung di dalam onChange jawaban.
  }, [view, assessmentId, answers]);

  /**
   * startAssessment : dipanggil tombol "Ikuti Asesmen"/"Ulangi Asesmen" pada kartu.
   *
   * Parameter: j = lowongan yang dipilih (GreenJob). Tidak mengembalikan nilai.
   * Langkah:
   *   1. Bila sudah ada permintaan berjalan (inFlightRef), langsung berhenti (cegah klik ganda).
   *   2. Tandai berjalan, nyalakan busy, catat lowongan terpilih, hapus galat lama.
   *   3. `await greenCareerService.startAssessment(j.id)` -> Edge Function mode "generate": memeriksa batas laju,
   *      membuat soal dengan AI, memasukkan BARIS BARU ke green_career_assessments (INSERT, status "interviewing"), dan
   *      mengembalikan { assessmentId, questions }.
   *   4. Simpan id dan soal; jawaban awal diambil dari readSavedDraft(assessmentId); layar berganti ke "questions".
   *   5. Galat (mis. batas laju terlampaui, AI gagal) -> pesan di kotak merah, layar tetap "list".
   *   6. `finally` melepas penanda dan busy.
   * Catatan: karena Edge Function selalu membuat id asesmen baru, readSavedDraft untuk id baru hampir pasti kosong;
   * draf sessionStorage praktis tidak memulihkan apa pun pada alur ini (lihat temuan di laporan).
   * Kalau diubah: menghapus `if (inFlightRef.current) return;` memungkinkan dua asesmen terbuat sekaligus (dan ikut
   * menghabiskan jatah 5 per jam).
   */
  const startAssessment = async (j: GreenJob) => {
    // Penjaga klik ganda: bila permintaan sedang berjalan, abaikan klik ini.
    if (inFlightRef.current) return;
    // Naikkan penanda segera (sinkron, tanpa menunggu render ulang).
    inFlightRef.current = true;
    // Blok `try`: pemanggilan Edge Function bisa gagal.
    try {
      // Nyalakan penanda sibuk, catat kartu yang diklik, hapus galat lama, dan simpan lowongan terpilih.
      setBusy(true); setBusyJobId(j.id); setError(""); setJob(j);
      /**
       * Panggil service yang meminta Edge Function `green-career-assessment` (mode generate) membuat soal asesmen untuk lowongan ini; `await` menunggu respons (bisa beberapa detik karena model AI).
       * Contoh hasil: `{ assessmentId: "uuid...", questions: [{ id: "q1", type: "mcq", question: "...", options: [...] }, ...] }`.
       * Bila gagal: service melempar galat (kuota habis, model gagal, jaringan putus) dan `catch` di bawah menampilkan pesan Indonesia.
       */
      // INTI AI: minta soal. Alurnya: browser memanggil Edge Function green-career-assessment mode "generate"; di sana LLM menyusun soal dari data lowongan. Setara Laravel: Http::post() ke controller yang memanggil API model AI.
      // Bentuk hasil: { assessmentId, questions: [...] }. Kunci API model ada di server, tidak pernah di browser. Kalau gagal, galatnya ditangkap catch di bawah.
      const res = await greenCareerService.startAssessment(j.id);
      // Simpan id asesmen dan soal; isi jawaban dari draf tersimpan bila pengguna sempat memulai sebelumnya; pindah ke layar soal.
      // Simpan id, soal, dan draf jawaban lama bila ada, lalu pindah ke layar soal.
      setAssessmentId(res.assessmentId); setQuestions(res.questions); setAnswers(readSavedDraft(res.assessmentId)); setView("questions");
    } catch (e) {
      // Gagal memulai asesmen.
      // Gagal memulai: tampilkan pesan galat di kotak merah; layar tetap daftar.
      setError(describeError(e, "Asesmen belum bisa dimulai. Coba lagi sebentar lagi."));
    // finally: buka kunci ganda-klik dan matikan penanda sibuk. Kalau inFlightRef tidak dikembalikan false, tombol tidak bisa dipakai lagi.
    } finally {
      // Turunkan penanda klik ganda agar tombol bisa dipakai lagi.
      inFlightRef.current = false;
      // Matikan penanda sibuk.
      setBusy(false);
      // Lepas kartu yang sedang sibuk.
      setBusyJobId(null);
    }
  };

  /**
   * submit : mengirim jawaban untuk dinilai (tombol "Kirim dan nilai kesiapanku").
   *
   * Tidak ada parameter. Langkah:
   *   1. Cegah klik ganda dengan inFlightRef.
   *   2. Hapus galat lama dan langsung pindah ke layar "analyzing" (animasi tunggu).
   *   3. `payload` = untuk tiap soal { id, question, answer }; `answers[q.id] ?? ""` memakai teks kosong bila belum diisi.
   *   4. `await greenCareerService.submitAssessment(assessmentId, payload)` -> Edge Function mode "score": mencocokkan
   *      jawaban dengan soal yang tersimpan di database, meminta AI menilai, mengkalibrasi skor dengan bukti jawaban, dan
   *      UPDATE baris asesmen (status, readiness_score, feedback).
   *   5. Sukses: hapus draf, simpan hasil ke Map completedResults (salinan baru `new Map(prev).set(...)`, bukan mengubah
   *      Map lama, supaya React mengenali perubahan), tampilkan layar "result".
   *   6. Gagal: tampilkan pesan dan KEMBALI ke "questions"; jawaban masih ada di state, jadi bisa dikirim ulang.
   *   7. `finally` melepas penanda.
   * Efek samping: panggilan jaringan, ubah state, hapus sessionStorage.
   * Kalau diubah: memindahkan setView("analyzing") ke sesudah await membuat layar soal tetap tampil selama penilaian
   * dan pengguna bisa menekan kirim lagi (dicegah hanya oleh inFlightRef).
   */
  const submit = async () => {
    // Penjaga klik ganda: abaikan bila penilaian sedang berjalan.
    if (inFlightRef.current) return;
    // Naikkan penanda sibuk.
    inFlightRef.current = true;
    // Hapus galat lama dan pindah ke layar "analyzing" (animasi menunggu).
    setError(""); setView("analyzing");
    // Blok `try`: penilaian oleh Edge Function bisa gagal.
    try {
      /**
       * Susun muatan jawaban: untuk tiap soal kirim id, teks soal, dan jawaban pengguna (`?? ""` bila belum dijawab).
       * Contoh: `[{ id: "q1", question: "Apa itu ...", answer: "Energi surya ..." }]`.
       */
      const payload = questions.map((q) => ({ id: q.id, question: q.question, answer: answers[q.id] ?? "" }));
      /**
       * Panggil Edge Function `green-career-assessment` (mode score): model AI menilai jawaban dan mengembalikan hasil penilaian; `await` menunggu.
       * Bila gagal: melempar galat; `catch` mengembalikan pengguna ke layar soal dengan jawaban utuh.
       */
      // INTI AI: kirim jawaban untuk dinilai. Edge Function mode "score" mencocokkan soal yang tersimpan di server lalu meminta LLM memberi nilai.
      const r = await greenCareerService.submitAssessment(assessmentId, payload);
      // Penilaian berhasil: hapus draf dari sessionStorage.
      clearSavedDraft(assessmentId);
      // Simpan hasil ke Map hasil lama; `new Map(prev).set(...)` menyalin Map lama (state tidak boleh diubah langsung) lalu menambah satu entri.
      if (job?.id) setCompletedResults((prev) => new Map(prev).set(job.id, r));
      // Tampilkan hasil dan pindah ke layar "result".
      setResult(r); setView("result");
    } catch (e) {
      // Penilaian gagal: jawaban tidak dihapus.
      // Jawaban tetap tersimpan di layar, jadi pengguna bisa mengirim ulang tanpa mengetik lagi.
      // Pesan galat; jawaban tidak hilang karena state `answers` tetap.
      setError(describeError(e, "Jawabanmu belum bisa dinilai. Jawabanmu masih ada di sini, coba kirim lagi."));
      // Kembali ke layar soal agar pengguna bisa mengirim ulang.
      setView("questions");
    // finally: buka kunci agar bisa mengirim lagi.
    } finally {
      // Turunkan penanda sibuk, baik sukses maupun gagal.
      inFlightRef.current = false;
    }
  };

  /**
   * reset : kembali ke layar daftar dan membersihkan semua state asesmen (soal, jawaban, hasil, galat). Draf
   * sessionStorage asesmen itu ikut dihapus. Dipakai tombol "Kembali" dan "Kembali ke daftar". Tidak memuat ulang daftar
   * lowongan (daftar yang sudah ada dipakai lagi; Map completedResults sudah diperbarui oleh submit).
   */
  const reset = () => {
    // Hapus draf asesmen yang sedang berjalan agar tidak muncul lagi di asesmen berikutnya.
    if (assessmentId) clearSavedDraft(assessmentId);
    // Kembalikan semua state asesmen ke awal dan tampilkan daftar.
    setView("list"); setJob(null); setResult(null); setQuestions([]); setAnswers({}); setError("");
  };
  // matchViews: tabel { id lowongan -> keadaan tampilan kecocokan }. `useMemo` menyimpan hasil dan hanya menghitung ulang
  // bila `jobs`, `profileSkills`, atau `skillsFailed` berubah. `as const` pada pasangan [id, view] membuat TypeScript
  // membacanya sebagai tuple (pasangan tetap) yang diterima konstruktor `new Map(...)`.
  // Skor kecocokan per pengguna (lib/greenMatch.ts, logika yang sama dengan halaman Lowongan); kartu tanpa skor di akhir.
  const matchViews = useMemo(
    // Untuk tiap lowongan buat pasangan [id, keadaan tampilan kecocokan]; `new Map(...)` mengubah daftar pasangan menjadi tabel pencarian per id.
    // Susun pasangan (id lowongan, tampilan kecocokan) untuk semua lowongan.
    () => new Map(jobs.map((j) => [j.id, greenMatchView(j, profileSkills, skillsFailed)] as const)),
    // Dependensi useMemo: hitung ulang bila lowongan atau skill berubah.
    [jobs, profileSkills, skillsFailed],
  );
  // shownJobs: daftar yang digambar, diurutkan menurut skor kecocokan per pengguna (tertinggi dulu). `matchViews.get`
  // bisa undefined, sehingga dipakai `v?.kind`; hanya keadaan "score" yang punya angka, selain itu null (di akhir).
  // Tidak di-memoize: murah dihitung.
  const shownJobs = sortByMatch(jobs, (j) => {
    // Ambil keadaan kecocokan lowongan ini dari tabel.
    const v = matchViews.get(j.id);
    // Hanya keadaan "score" yang punya angka; selain itu tanpa skor (null) sehingga diurutkan di akhir.
    return v?.kind === "score" ? v.score : null;
  });
  // allAnswered: true bila ada soal dan SEMUA terjawab. Pilihan ganda cukup tidak kosong; esai minimal 20 karakter
  // setelah dipangkas spasi (`.trim()`). `.every(...)` berhenti di soal pertama yang gagal.
  // UX-P7-15: pertanyaan esai minimal 20 karakter agar jawaban 1 huruf tidak dikirim ke AI.
  const allAnswered = questions.length > 0 && questions.every((q) => {
    // Jawaban soal ini; spasi di ujung dibuang.
    const trimmed = (answers[q.id] ?? "").trim();
    // Soal pilihan ganda cukup tidak kosong; soal esai minimal 20 karakter.
    return q.type === "mcq" ? trimmed.length > 0 : trimmed.length >= MIN_TEXT_ANSWER_CHARS;
  });

  // Susunan tampilan (JSX) di bawah. Komentar tidak boleh ditaruh di dalam JSX, jadi strukturnya dijelaskan di sini:
  //   1. <AppShell> lalu pembungkus tengah (maks 6xl).
  //   2. Kotak galat merah (role="alert") bila `error` terisi, tampil di layar mana pun.
  //   3. Tampil bersyarat menurut `view` (pola `{kondisi && <elemen />}`):
  //      "list"      : NeuralEcoHeader, lalu ternary bersarang: loading -> spinner; loadError -> ErrorState dengan
  //                    tombol coba lagi; jobs kosong -> pesan + tombol "Muat ulang" dan tautan ke /jobs; selain itu
  //                    kotak pemberitahuan + grid kartu JobCard (satu per lowongan di shownJobs). Tiap JobCard
  //                    menerima: lowongan, keadaan kecocokan, onStart (mulai asesmen), hasil lama (savedResult) dan
  //                    onViewResult (buka hasil lama tanpa mengulang asesmen), busy, loadingThis.
  //      "questions" : QuestionsView.
  //      "analyzing" : AnalyzingDiorama.
  //      "result"    : ResultView (hanya bila `result` ada).
  return (
    // Kerangka halaman dengan menu.
    <AppShell>
      {/* Kolom isi selebar maksimal `max-w-6xl`, ditengahkan. */}
      <div className="w-full max-w-6xl mx-auto flex flex-col items-center">
        {/* Kotak galat merah, tampil di layar mana pun bila `error` terisi. */}
        {error && (
          // Kotak galat.
          <div role="alert" className="w-full rounded-2xl bg-[#C0341A]/[6%] border-2 border-[#C0341A]/30 p-3 text-sm text-[#C0341A] mb-5 flex items-center gap-2">
            {/* Ikon dan pesan. */}
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" /> {error}
          </div>
        )}

        {/* Layar daftar lowongan hijau. */}
        {view === "list" && (
          // Fragment kosong <>: pembungkus tanpa elemen HTML tambahan.
          <>
            {/* Kepala bergambar bagian atas halaman. */}
            <NeuralEcoHeader />
            {/* Pilih tampilan daftar: memuat, galat, kosong, atau berisi (ternary bersarang). */}
            {loading ? (
              // Pemutar saat memuat (`role="status"` agar pembaca layar mengumumkan).
              // Selagi memuat:
              <div role="status" className="flex justify-center py-16 w-full"><Loader2 className="h-7 w-7 animate-spin text-brand-emerald" aria-label="Memuat" /></div>
            // Bila gagal memuat:
            ) : loadError ? (
              // Galat saat memuat daftar: kotak galat dengan tombol coba lagi (memanggil `load`).
              // kotak galat dengan tombol coba lagi.
              <ErrorState className="w-full" title="Lowongan karier hijau belum bisa dimuat" message={loadError} onRetry={load} />
            // Bila tidak ada lowongan hijau:
            ) : jobs.length === 0 ? (
              // Daftar kosong: pesan dan dua tombol.
              <div className="glass-solid rounded-3xl w-full text-center py-16 px-6 text-muted-foreground text-sm">
                {/* Ikon daun. */}
                <Leaf className="h-8 w-8 mx-auto text-brand-emerald mb-3" aria-hidden="true" />
                {/* Judul pesan kosong dari `greenCareerListNotice(0)`. */}
                <p className="font-semibold text-neutral-900">{greenCareerListNotice(0).title}</p>
                {/* Isi pesan kosong. */}
                <p className="mt-1.5 max-w-xl mx-auto">{greenCareerListNotice(0).body}</p>
                {/* Baris tombol "Muat ulang" dan "Cari lowongan". */}
                <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                  {/* Tombol muat ulang memanggil `load` lagi. */}
                  {/* Tombol muat ulang. */}
                  <button type="button" onClick={load} className="inline-flex min-h-11 items-center justify-center rounded-xl border-2 border-neutral-300 bg-white px-5 text-sm font-semibold text-neutral-800 hover:bg-neutral-50">
                    {/* Teks tombol. */}
                    Muat ulang
                  </button>
                  {/* Tautan ke halaman Lowongan. */}
                  {/* Tautan ke Lowongan. */}
                  <Link to="/jobs" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-neutral-900 px-6 text-sm font-semibold text-white hover:bg-neutral-800">
                    {/* Teks tautan. */}
                    Cari lowongan
                  </Link>
                </div>
              </div>
            // Bila ada lowongan: tampilkan daftar.
            ) : (
              // Wadah daftar.
              <div className="w-full flex flex-col gap-5">
                {/* Kotak pemberitahuan di atas daftar kartu. */}
                <div role="status" className="w-full rounded-2xl bg-emerald-50/80 border border-emerald-200 px-5 py-3.5 text-sm text-emerald-950 flex items-start gap-3">
                  {/* Ikon daun. */}
                  {/* Ikon daun. */}
                  <Leaf className="w-4 h-4 text-brand-emerald shrink-0 mt-0.5" aria-hidden="true" />
                  {/* Kolom teks pengantar. */}
                  <div>
                    {/* Judul pemberitahuan menurut jumlah lowongan. */}
                    <p className="font-semibold">{greenCareerListNotice(shownJobs.length).title}</p>
                    {/* Isi pemberitahuan. */}
                    <p className="text-xs text-emerald-900/80 mt-0.5">{greenCareerListNotice(shownJobs.length).body}</p>
                  </div>
                </div>
                {/* Grid kartu: 1 kolom di ponsel, 2 di layar sedang, 3 di layar lebar. */}
                <div className="w-full grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 opacity-0 animate-fade-up">
                  {/* Satu kartu untuk tiap lowongan yang diurutkan menurut kecocokan. */}
                  {shownJobs.map((j) => {
                    // Hasil asesmen lama lowongan ini bila ada.
                    const savedResult = completedResults.get(j.id);
                    // Kembalikan kartu lowongan.
                    return (
                      // Satu kartu per lowongan.
                      // key unik.
                      // job: Data lowongan.
                      // view: Tampilan kecocokan yang sudah dihitung.
                      // onStart: Tombol mulai asesmen.
                      // savedResult: Hasil asesmen yang pernah disimpan, bila ada.
                      // onViewResult: Tombol lihat hasil lama, hanya bila ada.
                      // busy: Ada proses berjalan: tombol lain dimatikan.
                      // loadingThis: Spinner hanya pada kartu ini.
                      <JobCard
                        key={j.id}
                        job={j}
                        view={matchViews.get(j.id)!}
                        onStart={() => startAssessment(j)}
                        savedResult={savedResult}
                        onViewResult={savedResult ? () => { setJob(j); setResult(savedResult); setView("result"); } : undefined}
                        busy={busy}
                        loadingThis={busyJobId === j.id}
                      />
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}

        {/* Layar soal asesmen. */}
        {view === "questions" && (
          // Komponen layar soal; menerima lowongan, soal, jawaban, pengubah jawaban, tombol kembali, dan tombol kirim.
          <QuestionsView job={job} questions={questions} answers={answers} setAnswers={setAnswers} onBack={reset} onSubmit={submit} allAnswered={allAnswered} />
        )}

        {/* Layar animasi saat jawaban sedang dinilai. */}
        {view === "analyzing" && <AnalyzingDiorama />}

        {/* Layar hasil, hanya bila `result` sudah ada. */}
        {view === "result" && result && <ResultView result={result} job={job} onBack={reset} />}
      </div>
    </AppShell>
  );
}

/**
 * JobCard : satu kartu lowongan hijau.
 *
 * Props:
 *   - job         : lowongan (GreenJob).
 *   - view        : keadaan label kecocokan (GreenMatchView) untuk lowongan ini.
 *   - onStart     : fungsi tanpa parameter, dipanggil tombol mulai asesmen.
 *   - savedResult : (opsional, tanda `?`) hasil asesmen lama untuk lowongan ini.
 *   - onViewResult: (opsional) fungsi pembuka hasil lama; hanya diberikan bila ada savedResult.
 *   - busy        : true bila ada asesmen yang sedang dimulai; mematikan tombol.
 *   - loadingThis : true bila kartu ini yang sedang dimulai (tampil "Menyiapkan asesmen...").
 * Mengembalikan: JSX kartu berisi ikon perusahaan, skor hijau (bila ada), judul, perusahaan, maksimal 3 tag ESG,
 * MatchBlock, baris skor asesmen lama + "Lihat hasil", tombol asesmen, tautan "Buka di Lowongan" dan "Situs asal".
 * Efek samping: tidak ada (komponen tampilan).
 * Kalau diubah: tautan "Buka di Lowongan" memakai `search={{ cari: job.title }}`, yang dibaca validateSearch di
 * src/routes/jobs.tsx; mengganti nama kunci `cari` memutus pengisian kotak pencarian otomatis.
 */
/* ── List: job card ── */
function JobCard({
  // Lowongan hijau yang ditampilkan kartu ini.
  job,
  // Keadaan tampilan kecocokan lowongan ini (skor, profil tanpa skill, gagal, dst.).
  view,
  // Fungsi yang dipanggil saat tombol "Ikuti Asesmen" ditekan.
  onStart,
  // Hasil asesmen lama lowongan ini; kosong bila belum pernah ikut.
  savedResult,
  // Fungsi untuk membuka hasil lama; hanya ada bila hasil lama ada.
  onViewResult,
  // true selama ada asesmen yang sedang dimulai (mematikan tombol).
  busy,
  // true bila kartu inilah yang sedang dimulai (menampilkan "Menyiapkan asesmen").
  loadingThis,
// Tipe props kartu.
}: {
  // Tipe: lowongan hijau.
  job: GreenJob;
  // Tipe: keadaan tampilan kecocokan.
  view: GreenMatchView;
  // Tipe: fungsi tanpa argumen dan tanpa nilai kembali.
  onStart: () => void;
  // Tipe: hasil asesmen, opsional (tanda `?`).
  savedResult?: AssessmentResult;
  // Tipe: fungsi opsional.
  onViewResult?: () => void;
  // Tipe: benar atau salah.
  busy: boolean;
  // Tipe: benar atau salah.
  // penanda memuat untuk kartu ini
  loadingThis: boolean;
// Akhir tipe props.
}) {
  // Skor hijau perkiraan AI dari kolom company_insight (jsonb). `?.` mencegah galat bila company_insight null.
  const esg = job.company_insight?.green_score;
  // Tag ESG; `?? []` memakai array kosong bila tidak ada. Hanya 3 tag pertama yang ditampilkan (`.slice(0, 3)`).
  const tags = job.company_insight?.esg_flags ?? [];
  // Susunan tampilan (JSX): kartu kaca berisi (a) ikon gedung dan skor hijau (tampil bila `typeof esg === "number"`),
  // (b) judul dan perusahaan, (c) tag ESG, (d) bagian bawah: MatchBlock, baris "Skor asesmen: N%" + tombol "Lihat hasil"
  // bila ada hasil lama, tombol "Ikuti Asesmen" (teks berubah menjadi "Ulangi Asesmen" bila sudah pernah, dan spinner bila
  // kartu ini sedang dimulai), lalu tautan "Buka di Lowongan" (ke /jobs?cari=<judul>) dan tautan "Situs asal". Tautan luar
  // hanya dibuat bila safeJobUrl menyatakan alamatnya http(s); memakai target="_blank" dan rel="noopener noreferrer"
  // agar tab baru tidak mendapat akses ke halaman ini.
  return (
    // Kartu kaca; `group` memungkinkan elemen anak berubah warna saat kartu disorot (`group-hover`).
    <div className="glass-solid rounded-2xl p-6 flex flex-col hover:-translate-y-1 transition-transform duration-300 group">
      {/* Baris atas: ikon gedung di kiri, skor hijau di kanan. */}
      <div className="flex items-start justify-between mb-4">
        {/* Kotak ikon gedung perusahaan. */}
        <div className="w-10 h-10 bg-neutral-100 border-2 border-neutral-300 rounded-xl flex items-center justify-center text-neutral-500"><Building2 className="w-5 h-5" aria-hidden="true" /></div>
        {/* Skor hijau hanya tampil bila `esg` bertipe angka (bukan undefined atau null). */}
        {typeof esg === "number" && (
          // Susunan kolom rata kanan.
          <div className="flex flex-col items-end">
            {/* Angka skor hijau (perkiraan AI dari kolom company_insight). */}
            <span className="font-mono text-xl font-extrabold text-brand-emerald">{esg}</span>
            {/* Keterangan bahwa angkanya perkiraan AI, bukan penilaian resmi. */}
            <span className="text-xs font-semibold text-neutral-500">Skor hijau (perkiraan AI)</span>
          </div>
        )}
      </div>
      {/* Judul lowongan. */}
      <h3 className="font-display text-lg font-bold text-neutral-900 leading-tight group-hover:text-brand-emerald transition-colors">{job.title}</h3>
      {/* Nama perusahaan. */}
      <p className="font-sans text-sm text-neutral-500 mt-1">{job.company}</p>
      {/* Tag ESG hanya tampil bila ada. */}
      {tags.length > 0 && (
        // Pembungkus tag, dibungkus ke baris berikutnya bila penuh (`flex-wrap`).
        <div className="flex flex-wrap gap-2 mt-4">
          {/* Tiga tag pertama saja (`slice(0, 3)`) agar kartu tidak melebar; `key` = tag itu sendiri. */}
          {tags.slice(0, 3).map((tag) => <span key={tag} className="px-2 py-1 bg-emerald-100 text-emerald-800 rounded text-xs font-bold border-2 border-emerald-300">{tag}</span>)}
        </div>
      )}
      {/* Bagian bawah kartu: kecocokan, hasil lama, tombol, tautan. */}
      <div className="mt-6 pt-5 border-t border-neutral-100 flex flex-col gap-3 mt-auto">
        {/* Blok kecocokan dengan profil pengguna. */}
        <MatchBlock view={view} />
        {/* Baris hasil asesmen lama, hanya bila ada. */}
        {savedResult && (
          // Kotak hijau muda berisi skor dan tombol.
          <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
            {/* Skor kesiapan hasil asesmen lama dalam persen. */}
            <span className="font-semibold">Skor asesmen: {savedResult.readinessScore}%</span>
            {/* Tombol lihat hasil hanya bila fungsi pembuka hasil ada. */}
            {onViewResult && (
              // Tombol membuka hasil lama tanpa mengulang asesmen.
              <button type="button" onClick={onViewResult} className="min-h-11 px-2 font-bold underline">
                {/* Teks tombol lihat hasil. */}
                Lihat hasil
              </button>
            )}
          </div>
        )}
        {/* Tombol mulai asesmen: dinonaktifkan selama ada asesmen yang dimulai; `aria-label` memberi nama jelas bagi pembaca layar. */}
        <button type="button" onClick={onStart} disabled={busy} aria-label={`Ikuti asesmen kesiapan untuk ${job.title} di ${job.company}`} className="w-full mt-2 min-h-11 bg-white border-2 border-brand-emerald text-brand-emerald hover:bg-brand-emerald hover:text-white font-sans font-bold text-sm py-2.5 rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-60">
          {/* Isi tombol: pemutar saat memuat, selain itu "Ulangi Asesmen" bila sudah pernah ikut atau "Ikuti Asesmen". */}
          {loadingThis ? <><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Menyiapkan asesmen...</> : <>{savedResult ? "Ulangi Asesmen" : "Ikuti Asesmen"} <ArrowRight className="w-4 h-4" aria-hidden="true" /></>}
        </button>
        {/* Baris dua tautan. */}
        <div className="flex flex-wrap gap-2">
          {/* Tautan ke /jobs dengan pencarian judul lowongan ini (`?cari=<judul>`). */}
          {/* to: Menuju halaman Lowongan. */}
          {/* search: Isi kotak cari dengan judul lowongan ini. */}
          {/* className: Kelas tampilan. */}
          <Link
            to="/jobs"
            search={{ cari: job.title }}
            className="flex-1 min-h-11 inline-flex items-center justify-center gap-1.5 rounded-lg border-2 border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-800 hover:border-[#0A5BE0] transition"
          >
            {/* Ikon dan teks. */}
            <Briefcase className="h-3.5 w-3.5" aria-hidden="true" /> Buka di Lowongan
          </Link>
          {/* Tautan situs asal hanya bila alamatnya http atau https (`safeJobUrl` menolak `javascript:` dan sejenisnya). */}
          {safeJobUrl(job.external_url) && (
            // Tautan ke situs asli lowongan; `target="_blank"` membuka tab baru dan `rel="noopener noreferrer"` mencegah tab baru mengakses halaman ini.
            // href: Alamat asli; safeJobUrl hanya meloloskan alamat web yang aman.
            // target: Buka di tab baru.
            // rel: Tab baru tidak bisa mengendalikan halaman ini.
            // className: Kelas tampilan.
            <a
              href={safeJobUrl(job.external_url) ?? undefined}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-11 inline-flex items-center justify-center gap-1 rounded-lg border-2 border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-700 hover:border-neutral-400 transition"
            >
              {/* Teks tautan. */}
              Situs asal <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
        {/* Catatan bahwa asesmen opsional, gratis, dan hasilnya hanya untuk pengguna. */}
        <p className="text-xs text-neutral-500 text-center">Opsional dan tanpa biaya. Hasilnya hanya untuk kamu.</p>
      </div>
    </div>
  );
}

/**
 * MatchBlock : label "Kecocokan dengan profilmu" pada kartu.
 *
 * Props: view (GreenMatchView). Mengembalikan fragment (<>...</>, pembungkus tanpa elemen) berisi persentase, bilah,
 * dan keterangan sesuai keadaan:
 *   - kind "score"             : persentase, bilah terisi, keterangan dasar ("N dari M skill cocok") dan tooltip daftar skill cocok;
 *   - kind "no-profile-skills" : tautan "lengkapi skill" ke /profile;
 *   - kind lain                : teks keterangan (role "alert" bila "unavailable", selain itu "status").
 * Efek samping: tidak ada.
 * Kalau diubah: bila `score ?? 0` pada lebar bilah diganti, bilah untuk kartu tanpa skor tidak lagi kosong.
 */
/* ── Kecocokan per pengguna: persentase dengan dasarnya, atau tanda strip dengan alasan angka belum ada ── */
function MatchBlock({ view }: { view: GreenMatchView }) {
  // score hanya ada pada keadaan "score". Pemeriksaan `view.kind === "score"` mempersempit tipe (type narrowing):
  // di dalam cabang itu TypeScript tahu `view.score` ada. Selain itu null, ditampilkan sebagai tanda strip.
  // Skor angka hanya pada keadaan "score"; selain itu null.
  const score = view.kind === "score" ? view.score : null;
  // Tampilan: baris judul + angka, bilah (lebar = skor persen), lalu satu dari tiga keterangan menurut `view.kind`.
  return (
    // Fragment kosong <>: pembungkus tanpa elemen HTML tambahan.
    <>
      {/* Baris judul dan angka. */}
      <div className="flex justify-between items-center text-xs">
        {/* Judul blok. */}
        {/* Label skor kecocokan. */}
        <span className="font-sans font-semibold text-neutral-600">Kecocokan dengan profilmu</span>
        {/* Skor, atau tanda strip bila belum ada. */}
        <span className="font-mono font-bold text-neutral-900">{score === null ? <><span aria-hidden="true">-</span><span className="sr-only">Belum ada skor</span></> : `${score}%`}</span>
      </div>
      {/* Latar bilah progres (disembunyikan dari pembaca layar). */}
      <div className="w-full h-1.5 bg-neutral-100 rounded-full overflow-hidden" aria-hidden="true">
        {/* Isi bilah: lebarnya persen skor (0 bila tidak ada skor). */}
        <div className="h-full bg-neutral-800 rounded-full" style={{ width: `${score ?? 0}%` }} />
      </div>
      {/* Keterangan di bawah bilah: tiga kemungkinan menurut keadaan. */}
      {view.kind === "score" ? (
        // Keadaan "score": keterangan skor; `title` menampilkan skill yang cocok saat kursor diarahkan.
        <p className="text-xs text-neutral-500" title={view.matched.length > 0 ? `Cocok: ${view.matched.join(", ")}` : undefined}>
          {/* Menjelaskan skor dihitung dari skill, bukan dari AI. */}
          {view.caption}. Dihitung dari skill di profilmu dan skill yang disebut lowongan.
        </p>
      // Bila profil belum punya skill:
      ) : view.kind === "no-profile-skills" ? (
        // Keadaan "no-profile-skills": tautan ke /profile untuk mengisi skill.
        // tautan ke Profil.
        <Link to="/profile" className="inline-flex min-h-11 items-center text-xs font-medium text-[#0A5BE0] underline underline-offset-4">
          {/* Teks ajakan. */}
          {view.text}
        </Link>
      // Keadaan lain: teks saja.
      ) : (
        // Keadaan lain: teks biasa; `role="alert"` bila tidak tersedia, selain itu "status".
        <p className="text-xs text-neutral-500" role={view.kind === "unavailable" ? "alert" : "status"}>{view.text}</p>
      )}
    </>
  );
}

/**
 * ECO_PATHS : tujuh path SVG untuk cabang pohon neural pada header. Format `d` SVG: "M x,y" = mulai di titik,
 * "C x1,y1 x2,y2 x,y" = kurva Bezier kubik (dua titik kendali lalu titik akhir). Semua cabang berawal dari akar
 * di (120,170) dan menyebar ke atas. Hanya hiasan.
 * ECO_DELAYS : nama kelas CSS (mf-d0 .. mf-d3) untuk jeda animasi gambar tiap cabang; urutannya sejajar dengan ECO_PATHS.
 * ECO_NODES : tujuh label melayang di ujung cabang. `pos` = kelas Tailwind posisi absolut, `d` = kelas jeda animasi
 * muncul, `t` = teks label (Net-Zero, Fair Pay, ESG+, ...), `lime` = true untuk label yang disorot warna hijau.
 * Kalau diubah: koordinat dan kelas `pos` harus sejajar; menggeser satu tanpa yang lain membuat label tidak
 * menempel di ujung cabang.
 */
/* ── Neural eco-tree header (reuses global draw-main / popUI / mf-d*) ── */
// Lintasan SVG tujuh cabang pohon (bentuk digambar oleh perintah kurva Bezier `C`).
const ECO_PATHS = [
  // Koordinat cabang pohon hiasan (data gambar SVG); satu baris per cabang.
  "M 120,170 C 105,150 115,120 90,105 C 65,90 40,110 20,80",
  // Cabang 2.
  "M 120,170 C 110,145 130,115 100,95 C 70,75 60,65 45,45",
  // Cabang 3.
  "M 120,170 C 115,140 105,110 105,90 C 105,70 90,45 75,25",
  // Cabang 4.
  "M 120,170 C 130,135 105,100 125,70 C 140,40 115,30 125,15",
  // Cabang 5.
  "M 120,170 C 125,145 135,115 135,90 C 135,65 155,50 175,30",
  // Cabang 6.
  "M 120,170 C 115,140 150,115 145,95 C 140,75 175,70 200,50",
  // Cabang 7.
  "M 120,170 C 125,150 145,120 155,105 C 165,90 195,110 220,90",
];
// Kelas jeda animasi untuk tiap cabang.
const ECO_DELAYS = ["mf-d0", "mf-d1", "mf-d2", "mf-d3", "mf-d2", "mf-d1", "mf-d0"];
// Tujuh label simpul: posisi (kelas Tailwind), jeda animasi, teks, dan penanda warna lime.
const ECO_NODES = [
  // Label daun 1: posisi, jeda animasi, teks, dan warna.
  { pos: "top-[80px] left-[35px] -translate-x-full -translate-y-1/2 pr-2", d: "mf-d1", t: "Net-Zero", lime: false },
  // Label 2.
  { pos: "top-[45px] left-[65px] -translate-x-full -translate-y-full pr-1 pb-1", d: "mf-d2", t: "Fair Pay", lime: false },
  // Label 3.
  { pos: "top-[25px] left-[95px] -translate-x-1/2 -translate-y-full pb-1", d: "mf-d3", t: "ESG+", lime: true },
  // Label 4.
  { pos: "top-[15px] left-[150px] -translate-x-1/2 -translate-y-full pb-1", d: "mf-d4", t: "Clean Tech", lime: false },
  // Label 5.
  { pos: "top-[30px] left-[200px] -translate-x-1/2 -translate-y-full pb-1", d: "mf-d3", t: "Low Carbon", lime: false },
  // Label 6.
  { pos: "top-[50px] left-[225px] -translate-y-full pl-1 pb-1", d: "mf-d2", t: "Equity", lime: false },
  // Label 7.
  { pos: "top-[90px] left-[250px] -translate-y-1/2 pl-2", d: "mf-d1", t: "Transparent", lime: false },
];

/**
 * NeuralEcoHeader : spanduk gelap di atas daftar: judul "Lowongan karier hijau", penjelasan bahwa penandaan hijau
 * hanya perkiraan AI (bukan sertifikasi), catatan bahwa asesmen opsional dan gratis, serta gambar pohon neural SVG
 * beranimasi di kanan. Tanpa props dan tanpa state. Kelas animasi (animate-draw-main, animate-popUI, mf-d*) ada di
 * src/styles.css.
 */
function NeuralEcoHeader() {
  // Susunan tampilan: kolom teks kiri (judul, deskripsi, catatan dengan ikon perisai), kolom ilustrasi kanan (<svg>
  // berisi tiap ECO_PATHS dua kali: lapisan kabur tebal sebagai cahaya dan lapisan garis tajam beranimasi; lalu satu
  // <div> label per ECO_NODES). `aria-hidden="true"` menyembunyikan ilustrasi dari pembaca layar karena hanya hiasan.
  return (
    // Kartu gelap berisi teks di kiri dan ilustrasi di kanan.
    <div className="w-full bg-[#0A0A0A] rounded-[2rem] p-8 lg:p-12 border-4 border-neutral-800 shadow-2xl relative overflow-hidden flex flex-col md:flex-row items-center justify-between min-h-[300px] mb-12">
      {/* Kolom teks kiri. */}
      <div className="relative z-10 md:w-1/2 flex flex-col items-start gap-4">
        {/* STATUS REQ-049: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/greenCareerHero.test.ts) | E2E BELUM */}
        {/* REQ-049: label kapital di atas judul dan warna aksen pada sebagian judul dihapus; teks dipadatkan tanpa membuang
            keterangan bahwa penandaan hijau hanya perkiraan AI dan bahwa asesmen menilai isi jawaban, bukan latar belakang. */}
        {/* Judul kepala. */}
        {/* Judul halaman. */}
        <h1 className="font-display text-3xl md:text-5xl font-extrabold text-white leading-tight">Lowongan karier hijau</h1>
        {/* Penegasan jujur: penandaan "hijau" adalah perkiraan AI, bukan sertifikasi. */}
        <p className="font-sans text-neutral-300 text-sm md:text-base leading-relaxed max-w-md">Lowongan di bidang lingkungan dan dampak sosial. Penandaannya perkiraan AI dari nama perusahaan dan peran, bukan sertifikasi.</p>
        {/* Catatan dengan ikon perisai. */}
        <div className="mt-2 flex items-start gap-2 text-xs text-neutral-400 max-w-md">
          {/* Ikon perisai. */}
          <Shield className="w-4 h-4 shrink-0 text-brand-emerald" aria-hidden="true" />
          {/* Teks catatan bahwa AI menilai isi jawaban, bukan latar belakang. */}
          <span>Asesmen kesiapan opsional dan gratis. AI menilai isi jawabanmu, bukan latar belakang pribadi.</span>
        </div>
      </div>

      {/* Kolom ilustrasi kanan (dekorasi, disembunyikan dari pembaca layar). */}
      <div aria-hidden="true" className="relative w-[340px] max-w-full h-[240px] mt-10 md:mt-0 opacity-90 md:opacity-100 flex items-center justify-center">
        {/* Kanvas SVG pohon. */}
        <svg viewBox="0 0 240 170" aria-hidden="true" className="w-full h-full overflow-visible drop-shadow-[0_0_15px_rgba(16,185,129,0.5)]">
          {/* Lapisan cahaya: tiap lintasan digambar tebal, kabur, dan transparan. */}
          <g stroke="#10b981" strokeWidth="8" fill="none" strokeLinecap="round" opacity="0.2" filter="blur(3px)">{ECO_PATHS.map((d, i) => <path key={i} d={d} />)}</g>
          {/* Lapisan garis tajam: tiap lintasan digambar dengan animasi menggambar. */}
          <g stroke="#10b981" strokeWidth="4" fill="none" strokeLinecap="round">{ECO_PATHS.map((d, i) => <path key={i} d={d} className={`animate-draw-main ${ECO_DELAYS[i]}`} />)}</g>
        </svg>
        {/* Satu label untuk tiap simpul. */}
        {ECO_NODES.map((n) => (
          // Posisi label menurut kelas dari data.
          <div key={n.t} className={`absolute ${n.pos} animate-popUI ${n.d}`}>
            {/* Kotak label; warna lime untuk simpul yang ditandai. */}
            <div className={`shadow-sm flex items-center gap-1.5 px-2 py-0.5 rounded border ${n.lime ? "bg-brand-emerald border-emerald-400 shadow-[0_0_10px_#10b981]" : "bg-neutral-900 border-brand-emerald"}`}>
              {/* Teks label. */}
              <span className={`font-display font-bold text-xs uppercase ${n.lime ? "text-[#0A0A0A]" : "text-white"}`}>{n.t}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * QuestionsView : layar soal asesmen.
 *
 * Props: job (lowongan atau null), questions (daftar soal), answers (objek jawaban), setAnswers (setter state dari
 * induk, bertipe `React.Dispatch<React.SetStateAction<...>>`, yaitu fungsi yang menerima nilai baru ATAU fungsi
 * pengubah), onBack (kembali ke daftar), onSubmit (kirim), allAnswered (tombol kirim aktif).
 * Langkah: hitung jumlah soal yang terjawab; "Kembali" memunculkan dialog konfirmasi bila ada jawaban (karena jawaban
 * akan hilang), kalau belum ada langsung kembali; tiap soal digambar sebagai radio (mcq) atau textarea (esai).
 * Efek samping: mengubah jawaban lewat setAnswers; state lokal hanya confirmLeaveOpen.
 * Kalau diubah: menghapus pengecekan `answered > 0` membuat tombol Kembali langsung membuang jawaban tanpa konfirmasi.
 */
/* ── Questions (real Q&A) ── */
// Komponen layar soal asesmen; menerima soal, jawaban, pengubah jawaban, dan dua tombol aksi lewat props.
function QuestionsView({ job, questions, answers, setAnswers, onBack, onSubmit, allAnswered }: {
  // data lowongan, daftar soal, dan jawaban (peta id soal ke teks)
  job: GreenJob | null; questions: AssessmentQuestion[]; answers: Record<string, string>;
  // pengubah jawaban, aksi kembali, aksi kirim, dan penanda semua terjawab
  setAnswers: React.Dispatch<React.SetStateAction<Record<string, string>>>; onBack: () => void; onSubmit: () => void; allAnswered: boolean;
// Akhir tipe props.
}) {
  // State lokal: apakah dialog "Keluar dari asesmen ini?" terbuka.
  // Dialog "Keluar dari asesmen ini?" terbuka atau tertutup.
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  // answered = banyak soal yang jawabannya tidak kosong (dipangkas spasi). Dipakai untuk penghitung "n/total" dan dialog.
  // Hitung soal yang sudah ada isinya (spasi dipangkas).
  const answered = questions.filter((q) => (answers[q.id] ?? "").trim().length > 0).length;
  // requestBack: bila sudah ada jawaban buka dialog, jika tidak langsung panggil onBack.
  // Tombol kembali: bila sudah ada jawaban, minta konfirmasi dulu.
  const requestBack = () => {
    // Ada jawaban: buka dialog agar jawaban tidak hilang tanpa sadar.
    if (answered > 0) setConfirmLeaveOpen(true);
    // Belum ada jawaban: langsung kembali.
    else onBack();
  };
  // Susunan tampilan: tombol Kembali, dialog konfirmasi (Dialog dengan tombol "Lanjut jawab" dan "Ya, keluar"), kartu
  // ringkasan (judul "Asesmen Kesiapan", lowongan, penghitung terjawab), daftar soal (`questions.map`, nomor `i + 1`),
  // dan tombol kirim yang mati bila !allAnswered. Pada pilihan ganda: `name={q.id}` mengelompokkan radio per soal,
  // `checked` membandingkan jawaban dengan opsi, `onChange` menyimpan opsi lewat setAnswers dengan spread
  // `{ ...p, [q.id]: opt }` (salin objek lama, ganti satu kunci; kurung siku = nama kunci dari variabel). Pada esai:
  // penghitung "n/20" dan teks "Panjang jawaban mencukupi." setelah mencapai batas.
  return (
    // Pembungkus layar soal.
    <div className="w-full max-w-2xl opacity-0 animate-fade-up">
      {/* Tombol Kembali memanggil `requestBack`. */}
      <button type="button" onClick={requestBack} className="min-h-11 text-sm text-muted-foreground hover:text-foreground inline-flex items-center gap-1 mb-4"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Kembali</button>
      {/* Dialog konfirmasi (komponen shadcn/ui di atas Radix); `open` dikendalikan state. */}
      <Dialog open={confirmLeaveOpen} onOpenChange={setConfirmLeaveOpen}>
        {/* Isi dialog. */}
        <DialogContent className="max-w-md">
          {/* Kepala dialog. */}
          <DialogHeader>
            {/* Judul dialog. */}
            <DialogTitle>Keluar dari asesmen ini?</DialogTitle>
            {/* Penjelasan dialog. */}
            <DialogDescription>
              {/* Peringatan jawaban akan hilang. */}
              {answered} jawaban yang sudah kamu tulis belum dikirim dan akan hilang jika kamu kembali ke daftar.
            </DialogDescription>
          </DialogHeader>
          {/* Kaki dialog berisi dua tombol. */}
          <DialogFooter className="gap-2 sm:gap-2">
            {/* Tombol "Lanjut jawab": menutup dialog. */}
            {/* Tombol batal keluar. */}
            <button type="button" onClick={() => setConfirmLeaveOpen(false)} className="min-h-11 rounded-xl border-2 border-neutral-300 px-4 text-sm font-semibold">
              {/* Teks tombol. */}
              Lanjut jawab
            </button>
            {/* Tombol "Ya, keluar". */}
            {/* type: Bukan tombol kirim. */}
            {/* onClick: Klik konfirmasi: */}
            {/* className: Kelas tampilan. */}
            <button
              type="button"
              onClick={() => {
                // tutup dialog,
                setConfirmLeaveOpen(false);
                // lalu kembali ke daftar.
                onBack();
              }}
              className="min-h-11 rounded-xl bg-neutral-900 px-5 text-sm font-semibold text-white"
            >
              {/* Teks tombol. */}
              Ya, keluar
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* Kotak ringkasan di atas soal. */}
      <div className="glass-solid rounded-3xl p-5 mb-5 flex items-center gap-4">
        {/* Kotak ikon robot. */}
        <div className="w-12 h-12 bg-neutral-900 text-brand-emerald rounded-xl flex items-center justify-center shadow-lg border-2 border-neutral-700"><Bot className="w-6 h-6" /></div>
        {/* Kolom judul dan nama lowongan. */}
        <div className="min-w-0 flex-1">
          {/* Judul "Asesmen Kesiapan". */}
          <h3 className="font-display text-lg font-bold text-neutral-900 leading-tight">Asesmen Kesiapan</h3>
          {/* Nama lowongan dan perusahaan (`?.` aman bila `job` null). */}
          <p className="font-sans text-sm text-neutral-500 truncate">{job?.title} · {job?.company}</p>
        </div>
        {/* Penghitung soal terjawab dari total. */}
        <div className="text-right shrink-0"><p className="font-mono text-sm font-bold text-brand-emerald">{answered}/{questions.length}</p><p className="text-xs text-neutral-500">terjawab</p></div>
      </div>
      {/* Daftar soal. */}
      <div className="space-y-4">
        {/* Satu kartu untuk tiap soal; `i` untuk nomor urut. */}
        {questions.map((q, i) => (
          // Kartu satu soal; `key` memakai id soal.
          <div key={q.id} className="glass-solid rounded-3xl p-5">
            {/* Teks soal bernomor; `id` dirujuk `aria-labelledby` agar kolom jawaban punya nama. */}
            <p id={`pertanyaan-${q.id}`} className="font-medium text-sm mb-3"><span className="text-brand-emerald font-bold mr-1">{i + 1}.</span>{q.question}</p>
            {/* Soal pilihan ganda (butuh opsi) menampilkan tombol radio, selain itu kotak teks esai. */}
            {q.type === "mcq" && q.options ? (
              // Kelompok radio (`role="radiogroup"`).
              <div role="radiogroup" aria-labelledby={`pertanyaan-${q.id}`} className="space-y-2">
                {/* Satu pilihan untuk tiap opsi. */}
                {q.options.map((opt, oi) => (
                  // Label pilihan; gaya berubah bila opsi ini sedang terpilih.
                  <label key={oi} className={`flex min-h-11 items-center gap-3 p-3 rounded-xl border cursor-pointer text-sm transition ${answers[q.id] === opt ? "border-brand-emerald bg-emerald-50" : "border-neutral-200 hover:border-emerald-300"}`}>
                    {/* Tombol radio: `checked` bila jawaban sama dengan opsi; `onChange` menyalin objek jawaban lama dan mengganti satu kunci (id soal). */}
                    {/* Pilihan ganda: satu tombol radio per opsi, nilainya disimpan ke answers. */}
                    <input type="radio" name={q.id} value={opt} checked={answers[q.id] === opt} onChange={() => setAnswers((p) => ({ ...p, [q.id]: opt }))} className="accent-[#10B981]" />{opt}
                  </label>
                ))}
              </div>
            // Bukan pilihan ganda: jawaban teks.
            ) : (
              // Cabang soal esai.
              <div>
                {/* Kotak teks esai terkontrol: nilai dari `answers`, tiap ketikan menyalin objek jawaban dan mengganti satu kunci. */}
                <textarea rows={3} aria-labelledby={`pertanyaan-${q.id}`} value={answers[q.id] ?? ""} onChange={(e) => setAnswers((p) => ({ ...p, [q.id]: e.target.value }))} placeholder="Tulis jawaban minimal 20 karakter..." className="w-full p-3 rounded-xl border-2 border-neutral-300 bg-white text-base md:text-sm resize-none focus:outline-none focus:border-brand-emerald" />
                {/* Penghitung panjang jawaban. */}
                <p className="mt-1.5 text-xs text-neutral-500">
                  {/* Bila jawaban belum mencapai batas minimal, tampilkan hitungan "n/20"; selain itu "Panjang jawaban mencukupi". */}
                  {/* Petunjuk panjang minimal. */}
                  {(answers[q.id] ?? "").trim().length < MIN_TEXT_ANSWER_CHARS
                    // Masih kurang: tampilkan hitungan karakter.
                    ? `Minimal ${MIN_TEXT_ANSWER_CHARS} karakter (${(answers[q.id] ?? "").trim().length}/${MIN_TEXT_ANSWER_CHARS}).`
                    // Sudah cukup.
                    : "Panjang jawaban mencukupi."}
                </p>
              </div>
            )}
          </div>
        ))}
      </div>
      {/* Tombol kirim: dinonaktifkan sampai semua soal terjawab. */}
      <button type="button" onClick={onSubmit} disabled={!allAnswered} className="mt-6 w-full min-h-12 rounded-xl bg-neutral-900 text-white font-semibold text-sm hover:bg-neutral-800 transition disabled:opacity-50 flex items-center justify-center gap-2">
        {/* Ikon kirim dan teks yang berubah menurut `allAnswered`. */}
        <Send className="h-4 w-4" aria-hidden="true" /> {allAnswered ? "Kirim dan nilai kesiapanku" : "Jawab semua pertanyaan dulu"}
      </button>
    </div>
  );
}

/**
 * AnalyzingDiorama : layar tunggu selama AI menilai. Tanpa props.
 * Bilah di bawah BUKAN progres asli: `progress` mulai 8, naik 7 tiap 450 ms, berhenti di 95 (`p >= 95 ? 95 : p + 7`),
 * karena lama penilaian sebenarnya tidak diketahui (komentar lama di dalam). Animasi kaca pembesar hanya hiasan.
 * Efek samping: satu timer setInterval yang dibersihkan saat komponen dilepas (`return () => clearInterval(t)`).
 * Kalau diubah: bila batas 95 dihapus, bilah bisa melewati 100 dan melebar keluar wadah.
 */
/* ── Analyzing (magnifier scan diorama) — shown while edge fn scores ── */
function AnalyzingDiorama() {
  // Bilah ini hanya penanda "sedang bekerja": waktu penilaian sebenarnya tidak diketahui, jadi tidak ada angka persen.
  // Persentase bilah; awal 8 dan naik tiap 450 ms sampai maksimal 95 (hanya penanda sibuk).
  const [progress, setProgress] = useState(8);
  // Efek dengan dependensi `[]`: pasang timer sekali saat layar ini muncul; fungsi yang dikembalikan adalah pembersih
  // yang dijalankan saat layar ditutup, supaya timer tidak terus berjalan.
  // Pasang timer sekali saat layar ini tampil.
  useEffect(() => {
    // Tiap 450 ms naikkan persen sebesar 7 sampai batas 95.
    const t = setInterval(() => setProgress((p) => (p >= 95 ? 95 : p + 7)), 450);
    // Pembersih: hentikan timer saat layar ditutup agar tidak terus berjalan.
    return () => clearInterval(t);
  // Dependensi []: pewaktu dipasang sekali; batang kemajuan ini tiruan (berhenti di 95 persen), bukan kemajuan sebenarnya dari server.
  }, []);
  // Susunan tampilan: kartu kaca dengan ikon robot berdenyut dan judul "AI sedang menilai jawabanmu", ilustrasi kertas
  // bergaris dengan kaca pembesar bergerak (hiasan, hanya kelas CSS animasi), lalu bilah progres di bagian bawah.
  // role="status" dan aria-live="polite" membuat pembaca layar mengumumkan teks tunggu.
  return (
    // Pembungkus layar menunggu; `aria-live="polite"` membuat pembaca layar membacakan teks tunggu.
    <div role="status" aria-live="polite" className="w-full flex flex-col items-center opacity-0 animate-fade-up">
      {/* Kartu kaca. */}
      <div className="w-full max-w-2xl glass-solid rounded-[2rem] p-8 overflow-hidden relative">
        {/* Latar kisi dekorasi. */}
        <div className="absolute inset-0 bg-cyber-grid opacity-30 z-0" />
        {/* Isi kartu di atas latar. */}
        <div className="relative z-10 flex flex-col items-center">
          {/* Baris ikon robot dan judul. */}
          <div className="flex items-center gap-3 mb-8">
            {/* Kotak ikon robot berdenyut. */}
            <div className="w-12 h-12 bg-neutral-900 text-brand-emerald rounded-xl flex items-center justify-center animate-gcPulseNode shadow-lg border-2 border-neutral-700"><Bot className="w-6 h-6" /></div>
            {/* Judul dan keterangan tunggu. */}
            <div><h3 className="font-display text-xl font-bold text-neutral-900 leading-tight">AI sedang menilai jawabanmu</h3><p className="text-xs text-neutral-600">Mohon tunggu dan jangan tutup halaman ini.</p></div>
          </div>
          {/* Gambar dokumen tiruan bergaris. */}
          <div className="relative w-full max-w-md bg-neutral-50 border-2 border-neutral-300 rounded-xl shadow-inner p-6 text-left overflow-hidden">
            {/* Garis judul dokumen tiruan. */}
            <div className="w-1/3 h-3 bg-neutral-300 rounded mb-4" />
            {/* Empat baris teks tiruan. */}
            {/* Gambar hiasan selama menunggu penilaian. */}
            <div className="space-y-4">
              {/* Baris tiruan. */}
              <div className="flex items-center gap-2"><div className="w-2 h-2 rounded-full bg-neutral-300 shrink-0" /><div className="h-2.5 bg-neutral-200 rounded w-full flex items-center relative"><div className="absolute left-[15%] w-[25%] h-3 bg-neutral-300 rounded animate-gcPopWord1 origin-left" /></div></div>
              {/* Baris tiruan. */}
              <div className="flex items-center gap-2"><div className="w-2 h-2 rounded-full bg-neutral-300 shrink-0" /><div className="h-2.5 bg-neutral-200 rounded w-[85%] flex items-center relative"><div className="absolute left-[40%] w-[30%] h-3 bg-neutral-300 rounded animate-gcPopWord2 origin-left" /></div></div>
              {/* Baris tiruan. */}
              <div className="flex items-center gap-2"><div className="w-2 h-2 rounded-full bg-neutral-300 shrink-0" /><div className="h-2.5 bg-neutral-200 rounded w-[95%] flex items-center relative"><div className="absolute left-[20%] w-[20%] h-3 bg-neutral-300 rounded animate-gcPopWord3 origin-left" /></div></div>
              {/* Baris tiruan. */}
              <div className="flex items-center gap-2"><div className="w-2 h-2 rounded-full bg-neutral-300 shrink-0" /><div className="h-2.5 bg-neutral-200 rounded w-[60%]" /></div>
            </div>
            {/* Kaca pembesar yang bergerak (dekorasi CSS). */}
            {/* Kaca pembesar hiasan. */}
            <div className="absolute top-9 left-4 w-12 h-12 border-2 border-brand-emerald bg-emerald-50/20 backdrop-blur-[2px] rounded-full shadow-[0_0_15px_rgba(16,185,129,0.5)] animate-gcMagnifyMove flex items-center justify-center pointer-events-none z-10">
              {/* Titik. */}
              <div className="w-1.5 h-1.5 bg-brand-emerald rounded-full shadow-sm" />
              {/* Garis tegak. */}
              <div className="absolute top-2 bottom-2 w-[1px] bg-brand-emerald/40" />
              {/* Garis datar. */}
              <div className="absolute left-2 right-2 h-[1px] bg-brand-emerald/40" />
              {/* Gagang. */}
              <div className="absolute -bottom-2.5 -right-2.5 w-4 h-2 bg-neutral-700 rotate-45 rounded-sm" />
            </div>
          </div>
          {/* Bilah progres dan teks tunggu. */}
          <div className="w-full max-w-md mt-8">
            {/* Teks "Sedang diproses...". */}
            <div className="mb-2 text-xs text-neutral-600">Sedang diproses...</div>
            {/* Latar bilah dan isinya. */}
            <div className="h-2 w-full bg-neutral-100 rounded-full overflow-hidden" aria-hidden="true"><div className="h-full bg-brand-emerald rounded-full transition-all duration-500 ease-out" style={{ width: `${progress}%` }} /></div>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * ResultView : layar hasil asesmen.
 *
 * Props: result (AssessmentResult), job (lowongan atau null), onBack (kembali ke daftar).
 * Isi: cincin skor SVG, kotak vonis (hijau bila "ready", oranye bila "needs_development"), tiga FeedbackCard
 * (Kekuatan, Perlu diperkuat, Pengembangan), dan tombol langkah berikutnya (ke /jobs, ke situs lowongan bila alamat
 * aman, "Perkuat profilku" ke /profile bila belum siap, "Kembali ke daftar").
 * Rumus cincin: jari-jari R = 45, keliling C = 2 * PI * R. Garis lingkaran dibuat putus dengan strokeDasharray = C
 * dan digeser dengan strokeDashoffset = off. off = C berarti kosong; off = C - skor/100 * C berarti terisi sebesar
 * skor. SVG diputar -90 derajat (kelas -rotate-90) supaya isian mulai dari atas. `Math.min(score / 100, 1)` menjepit
 * skor di atas 100.
 * Efek samping: satu timer 200 ms agar cincin terisi dengan transisi (1,4 detik) setelah tampil.
 * Kalau diubah: mengganti `ready` (result.status === "ready") mengubah warna dan teks vonis; ambang 70 ditentukan di
 * Edge Function, bukan di sini.
 */
/* ── Result (ring + verdict + real feedback) ── */
function ResultView({ result, job, onBack }: { result: AssessmentResult; job: GreenJob | null; onBack: () => void }) {
  // Skor kesiapan dari hasil penilaian (0 sampai 100).
  const score = result.readinessScore;
  // Status "ready" berarti lolos ambang kesiapan.
  const ready = result.status === "ready";
  // R = jari-jari lingkaran; C = kelilingnya. Dua konstanta dideklarasikan sekaligus dengan koma.
  const R = 45, C = 2 * Math.PI * R;
  // off = nilai strokeDashoffset sekarang; awalnya C (cincin kosong), lalu diisi oleh efek di bawah.
  // Posisi awal cincin kosong (offset sama dengan keliling).
  const [off, setOff] = useState(C);
  // Efek dengan dependensi `[C, score]`: 200 ms sesudah tampil (atau bila skor berganti) ubah `off` supaya cincin
  // terisi; fungsi pembersih membatalkan timer bila layar ditutup lebih awal.
  // Setelah 200 ms isi cincin sebanding skor (maksimal 100 persen); pembersih membatalkan timer; dependensi `[C, score]`.
  useEffect(() => { const t = setTimeout(() => setOff(C - (Math.min(score / 100, 1)) * C), 200); return () => clearTimeout(t); }, [C, score]);

  // Susunan tampilan: kartu hasil dengan judul "Asesmen Selesai", cincin skor (dua <circle>: latar abu-abu dan busur
  // berwarna), kotak vonis, tiga FeedbackCard memakai `result.feedback?.strengths` dan sejenisnya (`?.` aman bila
  // feedback tidak ada), lalu baris tombol langkah berikutnya. Pola `{kondisi && <elemen />}` menampilkan tombol bersyarat.
  return (
    // Pembungkus layar hasil.
    <div className="w-full flex flex-col items-center opacity-0 animate-fade-up">
      {/* Kartu hasil utama. */}
      <div className="w-full max-w-2xl glass-solid rounded-[2rem] p-8 md:p-10 relative overflow-hidden text-center">
        {/* Judul "Asesmen Selesai". */}
        <h2 className="font-display text-3xl font-extrabold text-neutral-900 mb-2">Asesmen Selesai</h2>
        {/* Penjelasan bahwa hasil hanya perkiraan AI sebagai bahan refleksi. */}
        <p className="font-sans text-neutral-600 mb-10">Penilaian kesiapanmu dari isi jawaban tertulis. Ini perkiraan AI sebagai bahan refleksi, bukan keputusan perusahaan.</p>

        {/* Pembungkus cincin skor. */}
        <div className="relative w-48 h-48 mx-auto flex items-center justify-center animate-float">
          {/* Kanvas SVG cincin diputar -90 derajat agar isian mulai dari atas. */}
          <svg className="w-full h-full -rotate-90" viewBox="0 0 120 120" role="img" aria-label={`Skor kesiapan ${score} dari 100`}>
            {/* Lingkaran latar abu-abu. */}
            <circle cx="60" cy="60" r={R} fill="none" stroke="#f5f5f5" strokeWidth="8" />
            {/* Lingkaran isian: warna hijau bila siap, oranye bila belum; `strokeDashoffset` mengatur panjang isian. */}
            <circle cx="60" cy="60" r={R} fill="none" stroke={ready ? "#10b981" : "#D9741A"} strokeWidth="8" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={off} style={{ transition: "stroke-dashoffset 1.4s cubic-bezier(0.16,1,0.3,1)" }} />
          </svg>
          {/* Angka skor di tengah cincin. */}
          <div className="absolute flex flex-col items-center">
            {/* Angka kesiapan dari penilaian. */}
            <span className="font-display text-4xl font-extrabold text-neutral-900">{score}%</span>
            {/* Label di bawah angka. */}
            <span className="text-xs font-bold mt-1" style={{ color: ready ? "#047857" : "#9a3412" }}>Kesiapan</span>
          </div>
        </div>

        {/* Kotak vonis: warna hijau bila siap, oranye bila belum. */}
        <div className="mt-12 rounded-xl p-5 text-left" style={{ background: ready ? "#ecfdf5" : "#fff7ed", border: `1px solid ${ready ? "#a7f3d0" : "#fed7aa"}` }}>
          {/* Judul vonis. */}
          <h4 className="font-display font-bold mb-2" style={{ color: ready ? "#065f46" : "#9a3412" }}>{ready ? "Kamu sudah cukup siap untuk melamar" : "Masih ada yang bisa diperkuat"}</h4>
          {/* Isi vonis. */}
          <p className="font-sans text-sm leading-relaxed" style={{ color: ready ? "#047857" : "#9a3412" }}>
            {/* Pesan berbeda untuk yang siap dan belum. */}
            {ready ? "Jawabanmu menunjukkan pemahaman yang baik tentang keberlanjutan. Langkah berikutnya: lihat lowongan yang cocok, lalu siapkan draf lamaranmu. Lamaran baru dikirim setelah kamu menyetujuinya." : "Hampir. Pelajari saran pengembangan di bawah, lalu coba lagi kapan saja. Ini bukan penolakan."}
          </p>
        </div>
      </div>

      {/* Tiga kartu umpan balik. */}
      <div className="w-full max-w-2xl grid md:grid-cols-3 gap-4 mt-5">
        {/* Kartu "Kekuatan" dari hasil AI. */}
        <FeedbackCard title="Kekuatan" icon={<CheckCircle2 className="h-4 w-4 text-brand-emerald" />} items={result.feedback?.strengths} color="#10b981" />
        {/* Kartu "Perlu diperkuat". */}
        <FeedbackCard title="Perlu diperkuat" icon={<TrendingUp className="h-4 w-4 text-[#D9741A]" />} items={result.feedback?.gaps} color="#D9741A" />
        {/* Kartu "Pengembangan". */}
        <FeedbackCard title="Pengembangan" icon={<GraduationCap className="h-4 w-4 text-[#0A5BE0]" />} items={result.feedback?.developmentPath} color="#0A5BE0" />
      </div>

      {/* Langkah berikutnya: tanpa ini pengguna selesai asesmen tanpa tahu harus ke mana */}
      {/* Baris tombol langkah berikutnya. */}
      <div className="mt-8 flex w-full max-w-2xl flex-col items-stretch gap-3 sm:flex-row sm:justify-center">
        {/* Tautan ke Lowongan. */}
        <Link to="/jobs" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-neutral-900 px-8 text-sm font-bold text-white shadow-md transition-colors hover:bg-neutral-800">
          {/* Tautan ke lowongan. */}
          <Briefcase className="h-4 w-4" aria-hidden="true" /> Lihat lowongan yang cocok
        </Link>
        {/* Tautan ke lowongan asli hanya bila ada alamat http(s) yang aman. */}
        {job && safeJobUrl(job.external_url) && (
          // Tautan buka lowongan di tab baru dengan `rel="noopener noreferrer"`.
          <a href={safeJobUrl(job.external_url) ?? undefined} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 border-brand-emerald px-6 text-sm font-bold text-brand-emerald transition-colors hover:bg-emerald-50">
            {/* Tautan ke situs asli. */}
            Buka lowongan {job.title} (tab baru) <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </a>
        )}
        {/* Tombol perkuat profil hanya bila belum siap. */}
        {!ready && (
          // Tautan ke /profile.
          <Link to="/profile" className="inline-flex min-h-12 items-center justify-center rounded-xl border-2 border-neutral-300 px-6 text-sm font-bold text-neutral-800 transition-colors hover:bg-neutral-50">
            {/* Tautan memperkuat profil. */}
            Perkuat profilku
          </Link>
        )}
        {/* Tombol kembali ke daftar. */}
        <button type="button" onClick={onBack} className="inline-flex min-h-12 items-center justify-center rounded-xl border-2 border-neutral-300 px-6 text-sm font-bold text-neutral-800 transition-colors hover:bg-neutral-50">Kembali ke daftar</button>
      </div>
    </div>
  );
}

/**
 * FeedbackCard : kartu daftar umpan balik.
 * Props: title (judul), icon (elemen ikon, bertipe React.ReactNode), items (daftar teks, opsional), color (warna
 * titik penanda). Bila items kosong atau tidak ada, ditampilkan satu butir berisi tanda strip (`items && items.length > 0 ? items : [...]`, array berisi satu tanda strip).
 * Tidak punya state; hanya tampilan.
 */
function FeedbackCard({ title, icon, items, color }: { title: string; icon: React.ReactNode; items?: string[]; color: string }) {
  // Mengembalikan JSX kartu umpan balik.
  return (
    // Kartu satu kolom umpan balik.
    <div className="glass-solid rounded-3xl p-4">
      {/* Judul dan ikon. */}
      <div className="flex items-center gap-1.5 font-semibold text-sm mb-2">{icon}{title}</div>
      {/* Daftar butir. */}
      <ul className="space-y-1.5">
        {/* Bila ada butir pakai butir itu, selain itu satu tanda strip; satu <li> per butir. */}
        {(items && items.length > 0 ? items : ["—"]).map((it, i) => (
          // Butir dengan penanda warna kecil.
          <li key={i} className="text-sm text-foreground/80 pl-3 relative"><span className="absolute left-0 top-1.5 h-1.5 w-1.5 rounded-sm" style={{ background: color }} />{it}</li>
        ))}
      </ul>
    </div>
  );
}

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
  greenCareerService, type GreenJob, type AssessmentQuestion, type AssessmentResult,
} from "@/services/greenCareerService";
// lucide-react = pustaka ikon SVG berupa komponen React (<Leaf />, <Bot />, dst.).
import {
  Leaf, Loader2, ArrowLeft, ArrowRight, AlertCircle, Shield, Building2, Bot,
  CheckCircle2, Send, GraduationCap, TrendingUp, ExternalLink, Briefcase,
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
  beforeLoad: async ({ location }) => {
    if (isMockMode()) return;
    const { data: { session } } = await supabase.auth.getSession();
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
  if (!id || typeof window === "undefined") return {};
  try {
    const raw = window.sessionStorage.getItem(draftKey(id));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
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
  if (!id || typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(draftKey(id), JSON.stringify(answers));
  } catch {
    // abaikan jika sessionStorage dibatasi
  }
}

/**
 * clearSavedDraft : menghapus draf satu asesmen dari sessionStorage. Dipanggil sesudah jawaban berhasil dikirim dan
 * saat pengguna keluar dari asesmen (reset). Galat penyimpanan ditelan.
 */
function clearSavedDraft(id: string): void {
  if (!id || typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(draftKey(id));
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
    try {
      setSkillsFailed(false);
      let userId = "mock-user";
      if (!isMockMode()) {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) throw new Error("Not authenticated");
        userId = user.id;
      }
      setProfileSkills(profileSkillList(await profileService.getSkillSource(userId)));
    } catch (err) {
      console.error("Error loading profile skills:", err);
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
    try {
      setLoading(true); setLoadError("");
      // Skill dimuat bersama daftar supaya urutan kartu tidak berpindah setelah tampil; hasil asesmen tersimpan dimuat paralel (BS-07).
      const persistedPromise = greenCareerService.listCompletedAssessments();
      const [list] = await Promise.all([greenCareerService.listGreenJobs(), loadProfileSkills()]);
      setJobs(list);
      setCompletedResults(await persistedPromise);
    } catch (e) {
      setLoadError(describeError(e, "Daftar lowongan karier hijau belum bisa dimuat."));
    } finally { setLoading(false); }
  };

  // Efek simpan draf. Dependensi `[view, assessmentId, answers]`: jalan setiap salah satunya berubah. Hanya menulis ke
  // sessionStorage bila layar sedang "questions" dan asesmen punya id. Kalau `answers` dikeluarkan dari array,
  // draf tidak ikut tersimpan saat pengguna mengetik.
  useEffect(() => {
    if (view === "questions" && assessmentId) {
      writeSavedDraft(assessmentId, answers);
    }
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
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      setBusy(true); setBusyJobId(j.id); setError(""); setJob(j);
      const res = await greenCareerService.startAssessment(j.id);
      setAssessmentId(res.assessmentId); setQuestions(res.questions); setAnswers(readSavedDraft(res.assessmentId)); setView("questions");
    } catch (e) {
      setError(describeError(e, "Asesmen belum bisa dimulai. Coba lagi sebentar lagi."));
    } finally {
      inFlightRef.current = false;
      setBusy(false);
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
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setError(""); setView("analyzing");
    try {
      const payload = questions.map((q) => ({ id: q.id, question: q.question, answer: answers[q.id] ?? "" }));
      const r = await greenCareerService.submitAssessment(assessmentId, payload);
      clearSavedDraft(assessmentId);
      if (job?.id) setCompletedResults((prev) => new Map(prev).set(job.id, r));
      setResult(r); setView("result");
    } catch (e) {
      // Jawaban tetap tersimpan di layar, jadi pengguna bisa mengirim ulang tanpa mengetik lagi.
      setError(describeError(e, "Jawabanmu belum bisa dinilai. Jawabanmu masih ada di sini, coba kirim lagi."));
      setView("questions");
    } finally {
      inFlightRef.current = false;
    }
  };

  /**
   * reset : kembali ke layar daftar dan membersihkan semua state asesmen (soal, jawaban, hasil, galat). Draf
   * sessionStorage asesmen itu ikut dihapus. Dipakai tombol "Kembali" dan "Kembali ke daftar". Tidak memuat ulang daftar
   * lowongan (daftar yang sudah ada dipakai lagi; Map completedResults sudah diperbarui oleh submit).
   */
  const reset = () => {
    if (assessmentId) clearSavedDraft(assessmentId);
    setView("list"); setJob(null); setResult(null); setQuestions([]); setAnswers({}); setError("");
  };
  // matchViews: tabel { id lowongan -> keadaan tampilan kecocokan }. `useMemo` menyimpan hasil dan hanya menghitung ulang
  // bila `jobs`, `profileSkills`, atau `skillsFailed` berubah. `as const` pada pasangan [id, view] membuat TypeScript
  // membacanya sebagai tuple (pasangan tetap) yang diterima konstruktor `new Map(...)`.
  // Skor kecocokan per pengguna (lib/greenMatch.ts, logika yang sama dengan halaman Lowongan); kartu tanpa skor di akhir.
  const matchViews = useMemo(
    () => new Map(jobs.map((j) => [j.id, greenMatchView(j, profileSkills, skillsFailed)] as const)),
    [jobs, profileSkills, skillsFailed],
  );
  // shownJobs: daftar yang digambar, diurutkan menurut skor kecocokan per pengguna (tertinggi dulu). `matchViews.get`
  // bisa undefined, sehingga dipakai `v?.kind`; hanya keadaan "score" yang punya angka, selain itu null (di akhir).
  // Tidak di-memoize: murah dihitung.
  const shownJobs = sortByMatch(jobs, (j) => {
    const v = matchViews.get(j.id);
    return v?.kind === "score" ? v.score : null;
  });
  // allAnswered: true bila ada soal dan SEMUA terjawab. Pilihan ganda cukup tidak kosong; esai minimal 20 karakter
  // setelah dipangkas spasi (`.trim()`). `.every(...)` berhenti di soal pertama yang gagal.
  // UX-P7-15: pertanyaan esai minimal 20 karakter agar jawaban 1 huruf tidak dikirim ke AI.
  const allAnswered = questions.length > 0 && questions.every((q) => {
    const trimmed = (answers[q.id] ?? "").trim();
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
    <AppShell>
      <div className="w-full max-w-6xl mx-auto flex flex-col items-center">
        {error && (
          <div role="alert" className="w-full rounded-2xl bg-[#C0341A]/[6%] border-2 border-[#C0341A]/30 p-3 text-sm text-[#C0341A] mb-5 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" /> {error}
          </div>
        )}

        {view === "list" && (
          <>
            <NeuralEcoHeader />
            {loading ? (
              <div role="status" className="flex justify-center py-16 w-full"><Loader2 className="h-7 w-7 animate-spin text-brand-emerald" aria-label="Memuat" /></div>
            ) : loadError ? (
              <ErrorState className="w-full" title="Lowongan karier hijau belum bisa dimuat" message={loadError} onRetry={load} />
            ) : jobs.length === 0 ? (
              <div className="glass-solid rounded-3xl w-full text-center py-16 px-6 text-muted-foreground text-sm">
                <Leaf className="h-8 w-8 mx-auto text-brand-emerald mb-3" aria-hidden="true" />
                <p className="font-semibold text-neutral-900">{greenCareerListNotice(0).title}</p>
                <p className="mt-1.5 max-w-xl mx-auto">{greenCareerListNotice(0).body}</p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                  <button type="button" onClick={load} className="inline-flex min-h-11 items-center justify-center rounded-xl border-2 border-neutral-300 bg-white px-5 text-sm font-semibold text-neutral-800 hover:bg-neutral-50">
                    Muat ulang
                  </button>
                  <Link to="/jobs" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-neutral-900 px-6 text-sm font-semibold text-white hover:bg-neutral-800">
                    Cari lowongan
                  </Link>
                </div>
              </div>
            ) : (
              <div className="w-full flex flex-col gap-5">
                <div role="status" className="w-full rounded-2xl bg-emerald-50/80 border border-emerald-200 px-5 py-3.5 text-sm text-emerald-950 flex items-start gap-3">
                  <Leaf className="w-4 h-4 text-brand-emerald shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">{greenCareerListNotice(shownJobs.length).title}</p>
                    <p className="text-xs text-emerald-900/80 mt-0.5">{greenCareerListNotice(shownJobs.length).body}</p>
                  </div>
                </div>
                <div className="w-full grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 opacity-0 animate-fade-up">
                  {shownJobs.map((j) => {
                    const savedResult = completedResults.get(j.id);
                    return (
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

        {view === "questions" && (
          <QuestionsView job={job} questions={questions} answers={answers} setAnswers={setAnswers} onBack={reset} onSubmit={submit} allAnswered={allAnswered} />
        )}

        {view === "analyzing" && <AnalyzingDiorama />}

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
  job,
  view,
  onStart,
  savedResult,
  onViewResult,
  busy,
  loadingThis,
}: {
  job: GreenJob;
  view: GreenMatchView;
  onStart: () => void;
  savedResult?: AssessmentResult;
  onViewResult?: () => void;
  busy: boolean;
  loadingThis: boolean;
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
    <div className="glass-solid rounded-2xl p-6 flex flex-col hover:-translate-y-1 transition-transform duration-300 group">
      <div className="flex items-start justify-between mb-4">
        <div className="w-10 h-10 bg-neutral-100 border-2 border-neutral-300 rounded-xl flex items-center justify-center text-neutral-500"><Building2 className="w-5 h-5" aria-hidden="true" /></div>
        {typeof esg === "number" && (
          <div className="flex flex-col items-end">
            <span className="font-mono text-xl font-extrabold text-brand-emerald">{esg}</span>
            <span className="text-xs font-semibold text-neutral-500">Skor hijau (perkiraan AI)</span>
          </div>
        )}
      </div>
      <h3 className="font-display text-lg font-bold text-neutral-900 leading-tight group-hover:text-brand-emerald transition-colors">{job.title}</h3>
      <p className="font-sans text-sm text-neutral-500 mt-1">{job.company}</p>
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-2 mt-4">
          {tags.slice(0, 3).map((tag) => <span key={tag} className="px-2 py-1 bg-emerald-100 text-emerald-800 rounded text-xs font-bold border-2 border-emerald-300">{tag}</span>)}
        </div>
      )}
      <div className="mt-6 pt-5 border-t border-neutral-100 flex flex-col gap-3 mt-auto">
        <MatchBlock view={view} />
        {savedResult && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
            <span className="font-semibold">Skor asesmen: {savedResult.readinessScore}%</span>
            {onViewResult && (
              <button type="button" onClick={onViewResult} className="min-h-11 px-2 font-bold underline">
                Lihat hasil
              </button>
            )}
          </div>
        )}
        <button type="button" onClick={onStart} disabled={busy} aria-label={`Ikuti asesmen kesiapan untuk ${job.title} di ${job.company}`} className="w-full mt-2 min-h-11 bg-white border-2 border-brand-emerald text-brand-emerald hover:bg-brand-emerald hover:text-white font-sans font-bold text-sm py-2.5 rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-60">
          {loadingThis ? <><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Menyiapkan asesmen...</> : <>{savedResult ? "Ulangi Asesmen" : "Ikuti Asesmen"} <ArrowRight className="w-4 h-4" aria-hidden="true" /></>}
        </button>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/jobs"
            search={{ cari: job.title }}
            className="flex-1 min-h-11 inline-flex items-center justify-center gap-1.5 rounded-lg border-2 border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-800 hover:border-[#0A5BE0] transition"
          >
            <Briefcase className="h-3.5 w-3.5" aria-hidden="true" /> Buka di Lowongan
          </Link>
          {safeJobUrl(job.external_url) && (
            <a
              href={safeJobUrl(job.external_url) ?? undefined}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-11 inline-flex items-center justify-center gap-1 rounded-lg border-2 border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-700 hover:border-neutral-400 transition"
            >
              Situs asal <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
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
  const score = view.kind === "score" ? view.score : null;
  // Tampilan: baris judul + angka, bilah (lebar = skor persen), lalu satu dari tiga keterangan menurut `view.kind`.
  return (
    <>
      <div className="flex justify-between items-center text-xs">
        <span className="font-sans font-semibold text-neutral-600">Kecocokan dengan profilmu</span>
        <span className="font-mono font-bold text-neutral-900">{score === null ? <><span aria-hidden="true">-</span><span className="sr-only">Belum ada skor</span></> : `${score}%`}</span>
      </div>
      <div className="w-full h-1.5 bg-neutral-100 rounded-full overflow-hidden" aria-hidden="true">
        <div className="h-full bg-neutral-800 rounded-full" style={{ width: `${score ?? 0}%` }} />
      </div>
      {view.kind === "score" ? (
        <p className="text-xs text-neutral-500" title={view.matched.length > 0 ? `Cocok: ${view.matched.join(", ")}` : undefined}>
          {view.caption}. Dihitung dari skill di profilmu dan skill yang disebut lowongan.
        </p>
      ) : view.kind === "no-profile-skills" ? (
        <Link to="/profile" className="inline-flex min-h-11 items-center text-xs font-medium text-[#0A5BE0] underline underline-offset-4">
          {view.text}
        </Link>
      ) : (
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
const ECO_PATHS = [
  "M 120,170 C 105,150 115,120 90,105 C 65,90 40,110 20,80",
  "M 120,170 C 110,145 130,115 100,95 C 70,75 60,65 45,45",
  "M 120,170 C 115,140 105,110 105,90 C 105,70 90,45 75,25",
  "M 120,170 C 130,135 105,100 125,70 C 140,40 115,30 125,15",
  "M 120,170 C 125,145 135,115 135,90 C 135,65 155,50 175,30",
  "M 120,170 C 115,140 150,115 145,95 C 140,75 175,70 200,50",
  "M 120,170 C 125,150 145,120 155,105 C 165,90 195,110 220,90",
];
const ECO_DELAYS = ["mf-d0", "mf-d1", "mf-d2", "mf-d3", "mf-d2", "mf-d1", "mf-d0"];
const ECO_NODES = [
  { pos: "top-[80px] left-[35px] -translate-x-full -translate-y-1/2 pr-2", d: "mf-d1", t: "Net-Zero", lime: false },
  { pos: "top-[45px] left-[65px] -translate-x-full -translate-y-full pr-1 pb-1", d: "mf-d2", t: "Fair Pay", lime: false },
  { pos: "top-[25px] left-[95px] -translate-x-1/2 -translate-y-full pb-1", d: "mf-d3", t: "ESG+", lime: true },
  { pos: "top-[15px] left-[150px] -translate-x-1/2 -translate-y-full pb-1", d: "mf-d4", t: "Clean Tech", lime: false },
  { pos: "top-[30px] left-[200px] -translate-x-1/2 -translate-y-full pb-1", d: "mf-d3", t: "Low Carbon", lime: false },
  { pos: "top-[50px] left-[225px] -translate-y-full pl-1 pb-1", d: "mf-d2", t: "Equity", lime: false },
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
    <div className="w-full bg-[#0A0A0A] rounded-[2rem] p-8 lg:p-12 border-4 border-neutral-800 shadow-2xl relative overflow-hidden flex flex-col md:flex-row items-center justify-between min-h-[300px] mb-12">
      <div className="relative z-10 md:w-1/2 flex flex-col items-start gap-4">
        {/* STATUS REQ-049: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/greenCareerHero.test.ts) | E2E BELUM */}
        {/* REQ-049: label kapital di atas judul dan warna aksen pada sebagian judul dihapus; teks dipadatkan tanpa membuang
            keterangan bahwa penandaan hijau hanya perkiraan AI dan bahwa asesmen menilai isi jawaban, bukan latar belakang. */}
        <h1 className="font-display text-3xl md:text-5xl font-extrabold text-white leading-tight">Lowongan karier hijau</h1>
        <p className="font-sans text-neutral-300 text-sm md:text-base leading-relaxed max-w-md">Lowongan di bidang lingkungan dan dampak sosial. Penandaannya perkiraan AI dari nama perusahaan dan peran, bukan sertifikasi.</p>
        <div className="mt-2 flex items-start gap-2 text-xs text-neutral-400 max-w-md">
          <Shield className="w-4 h-4 shrink-0 text-brand-emerald" aria-hidden="true" />
          <span>Asesmen kesiapan opsional dan gratis. AI menilai isi jawabanmu, bukan latar belakang pribadi.</span>
        </div>
      </div>

      <div aria-hidden="true" className="relative w-[340px] max-w-full h-[240px] mt-10 md:mt-0 opacity-90 md:opacity-100 flex items-center justify-center">
        <svg viewBox="0 0 240 170" aria-hidden="true" className="w-full h-full overflow-visible drop-shadow-[0_0_15px_rgba(16,185,129,0.5)]">
          <g stroke="#10b981" strokeWidth="8" fill="none" strokeLinecap="round" opacity="0.2" filter="blur(3px)">{ECO_PATHS.map((d, i) => <path key={i} d={d} />)}</g>
          <g stroke="#10b981" strokeWidth="4" fill="none" strokeLinecap="round">{ECO_PATHS.map((d, i) => <path key={i} d={d} className={`animate-draw-main ${ECO_DELAYS[i]}`} />)}</g>
        </svg>
        {ECO_NODES.map((n) => (
          <div key={n.t} className={`absolute ${n.pos} animate-popUI ${n.d}`}>
            <div className={`shadow-sm flex items-center gap-1.5 px-2 py-0.5 rounded border ${n.lime ? "bg-brand-emerald border-emerald-400 shadow-[0_0_10px_#10b981]" : "bg-neutral-900 border-brand-emerald"}`}>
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
function QuestionsView({ job, questions, answers, setAnswers, onBack, onSubmit, allAnswered }: {
  job: GreenJob | null; questions: AssessmentQuestion[]; answers: Record<string, string>;
  setAnswers: React.Dispatch<React.SetStateAction<Record<string, string>>>; onBack: () => void; onSubmit: () => void; allAnswered: boolean;
}) {
  // State lokal: apakah dialog "Keluar dari asesmen ini?" terbuka.
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  // answered = banyak soal yang jawabannya tidak kosong (dipangkas spasi). Dipakai untuk penghitung "n/total" dan dialog.
  const answered = questions.filter((q) => (answers[q.id] ?? "").trim().length > 0).length;
  // requestBack: bila sudah ada jawaban buka dialog, jika tidak langsung panggil onBack.
  const requestBack = () => {
    if (answered > 0) setConfirmLeaveOpen(true);
    else onBack();
  };
  // Susunan tampilan: tombol Kembali, dialog konfirmasi (Dialog dengan tombol "Lanjut jawab" dan "Ya, keluar"), kartu
  // ringkasan (judul "Asesmen Kesiapan", lowongan, penghitung terjawab), daftar soal (`questions.map`, nomor `i + 1`),
  // dan tombol kirim yang mati bila !allAnswered. Pada pilihan ganda: `name={q.id}` mengelompokkan radio per soal,
  // `checked` membandingkan jawaban dengan opsi, `onChange` menyimpan opsi lewat setAnswers dengan spread
  // `{ ...p, [q.id]: opt }` (salin objek lama, ganti satu kunci; kurung siku = nama kunci dari variabel). Pada esai:
  // penghitung "n/20" dan teks "Panjang jawaban mencukupi." setelah mencapai batas.
  return (
    <div className="w-full max-w-2xl opacity-0 animate-fade-up">
      <button type="button" onClick={requestBack} className="min-h-11 text-sm text-muted-foreground hover:text-foreground inline-flex items-center gap-1 mb-4"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Kembali</button>
      <Dialog open={confirmLeaveOpen} onOpenChange={setConfirmLeaveOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Keluar dari asesmen ini?</DialogTitle>
            <DialogDescription>
              {answered} jawaban yang sudah kamu tulis belum dikirim dan akan hilang jika kamu kembali ke daftar.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <button type="button" onClick={() => setConfirmLeaveOpen(false)} className="min-h-11 rounded-xl border-2 border-neutral-300 px-4 text-sm font-semibold">
              Lanjut jawab
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmLeaveOpen(false);
                onBack();
              }}
              className="min-h-11 rounded-xl bg-neutral-900 px-5 text-sm font-semibold text-white"
            >
              Ya, keluar
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <div className="glass-solid rounded-3xl p-5 mb-5 flex items-center gap-4">
        <div className="w-12 h-12 bg-neutral-900 text-brand-emerald rounded-xl flex items-center justify-center shadow-lg border-2 border-neutral-700"><Bot className="w-6 h-6" /></div>
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-lg font-bold text-neutral-900 leading-tight">Asesmen Kesiapan</h3>
          <p className="font-sans text-sm text-neutral-500 truncate">{job?.title} · {job?.company}</p>
        </div>
        <div className="text-right shrink-0"><p className="font-mono text-sm font-bold text-brand-emerald">{answered}/{questions.length}</p><p className="text-xs text-neutral-500">terjawab</p></div>
      </div>
      <div className="space-y-4">
        {questions.map((q, i) => (
          <div key={q.id} className="glass-solid rounded-3xl p-5">
            <p id={`pertanyaan-${q.id}`} className="font-medium text-sm mb-3"><span className="text-brand-emerald font-bold mr-1">{i + 1}.</span>{q.question}</p>
            {q.type === "mcq" && q.options ? (
              <div role="radiogroup" aria-labelledby={`pertanyaan-${q.id}`} className="space-y-2">
                {q.options.map((opt, oi) => (
                  <label key={oi} className={`flex min-h-11 items-center gap-3 p-3 rounded-xl border cursor-pointer text-sm transition ${answers[q.id] === opt ? "border-brand-emerald bg-emerald-50" : "border-neutral-200 hover:border-emerald-300"}`}>
                    <input type="radio" name={q.id} value={opt} checked={answers[q.id] === opt} onChange={() => setAnswers((p) => ({ ...p, [q.id]: opt }))} className="accent-[#10B981]" />{opt}
                  </label>
                ))}
              </div>
            ) : (
              <div>
                <textarea rows={3} aria-labelledby={`pertanyaan-${q.id}`} value={answers[q.id] ?? ""} onChange={(e) => setAnswers((p) => ({ ...p, [q.id]: e.target.value }))} placeholder="Tulis jawaban minimal 20 karakter..." className="w-full p-3 rounded-xl border-2 border-neutral-300 bg-white text-base md:text-sm resize-none focus:outline-none focus:border-brand-emerald" />
                <p className="mt-1.5 text-xs text-neutral-500">
                  {(answers[q.id] ?? "").trim().length < MIN_TEXT_ANSWER_CHARS
                    ? `Minimal ${MIN_TEXT_ANSWER_CHARS} karakter (${(answers[q.id] ?? "").trim().length}/${MIN_TEXT_ANSWER_CHARS}).`
                    : "Panjang jawaban mencukupi."}
                </p>
              </div>
            )}
          </div>
        ))}
      </div>
      <button type="button" onClick={onSubmit} disabled={!allAnswered} className="mt-6 w-full min-h-12 rounded-xl bg-neutral-900 text-white font-semibold text-sm hover:bg-neutral-800 transition disabled:opacity-50 flex items-center justify-center gap-2">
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
  const [progress, setProgress] = useState(8);
  // Efek dengan dependensi `[]`: pasang timer sekali saat layar ini muncul; fungsi yang dikembalikan adalah pembersih
  // yang dijalankan saat layar ditutup, supaya timer tidak terus berjalan.
  useEffect(() => {
    const t = setInterval(() => setProgress((p) => (p >= 95 ? 95 : p + 7)), 450);
    return () => clearInterval(t);
  }, []);
  // Susunan tampilan: kartu kaca dengan ikon robot berdenyut dan judul "AI sedang menilai jawabanmu", ilustrasi kertas
  // bergaris dengan kaca pembesar bergerak (hiasan, hanya kelas CSS animasi), lalu bilah progres di bagian bawah.
  // role="status" dan aria-live="polite" membuat pembaca layar mengumumkan teks tunggu.
  return (
    <div role="status" aria-live="polite" className="w-full flex flex-col items-center opacity-0 animate-fade-up">
      <div className="w-full max-w-2xl glass-solid rounded-[2rem] p-8 overflow-hidden relative">
        <div className="absolute inset-0 bg-cyber-grid opacity-30 z-0" />
        <div className="relative z-10 flex flex-col items-center">
          <div className="flex items-center gap-3 mb-8">
            <div className="w-12 h-12 bg-neutral-900 text-brand-emerald rounded-xl flex items-center justify-center animate-gcPulseNode shadow-lg border-2 border-neutral-700"><Bot className="w-6 h-6" /></div>
            <div><h3 className="font-display text-xl font-bold text-neutral-900 leading-tight">AI sedang menilai jawabanmu</h3><p className="text-xs text-neutral-600">Mohon tunggu dan jangan tutup halaman ini.</p></div>
          </div>
          <div className="relative w-full max-w-md bg-neutral-50 border-2 border-neutral-300 rounded-xl shadow-inner p-6 text-left overflow-hidden">
            <div className="w-1/3 h-3 bg-neutral-300 rounded mb-4" />
            <div className="space-y-4">
              <div className="flex items-center gap-2"><div className="w-2 h-2 rounded-full bg-neutral-300 shrink-0" /><div className="h-2.5 bg-neutral-200 rounded w-full flex items-center relative"><div className="absolute left-[15%] w-[25%] h-3 bg-neutral-300 rounded animate-gcPopWord1 origin-left" /></div></div>
              <div className="flex items-center gap-2"><div className="w-2 h-2 rounded-full bg-neutral-300 shrink-0" /><div className="h-2.5 bg-neutral-200 rounded w-[85%] flex items-center relative"><div className="absolute left-[40%] w-[30%] h-3 bg-neutral-300 rounded animate-gcPopWord2 origin-left" /></div></div>
              <div className="flex items-center gap-2"><div className="w-2 h-2 rounded-full bg-neutral-300 shrink-0" /><div className="h-2.5 bg-neutral-200 rounded w-[95%] flex items-center relative"><div className="absolute left-[20%] w-[20%] h-3 bg-neutral-300 rounded animate-gcPopWord3 origin-left" /></div></div>
              <div className="flex items-center gap-2"><div className="w-2 h-2 rounded-full bg-neutral-300 shrink-0" /><div className="h-2.5 bg-neutral-200 rounded w-[60%]" /></div>
            </div>
            <div className="absolute top-9 left-4 w-12 h-12 border-2 border-brand-emerald bg-emerald-50/20 backdrop-blur-[2px] rounded-full shadow-[0_0_15px_rgba(16,185,129,0.5)] animate-gcMagnifyMove flex items-center justify-center pointer-events-none z-10">
              <div className="w-1.5 h-1.5 bg-brand-emerald rounded-full shadow-sm" />
              <div className="absolute top-2 bottom-2 w-[1px] bg-brand-emerald/40" />
              <div className="absolute left-2 right-2 h-[1px] bg-brand-emerald/40" />
              <div className="absolute -bottom-2.5 -right-2.5 w-4 h-2 bg-neutral-700 rotate-45 rounded-sm" />
            </div>
          </div>
          <div className="w-full max-w-md mt-8">
            <div className="mb-2 text-xs text-neutral-600">Sedang diproses...</div>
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
  const score = result.readinessScore;
  const ready = result.status === "ready";
  // R = jari-jari lingkaran; C = kelilingnya. Dua konstanta dideklarasikan sekaligus dengan koma.
  const R = 45, C = 2 * Math.PI * R;
  // off = nilai strokeDashoffset sekarang; awalnya C (cincin kosong), lalu diisi oleh efek di bawah.
  const [off, setOff] = useState(C);
  // Efek dengan dependensi `[C, score]`: 200 ms sesudah tampil (atau bila skor berganti) ubah `off` supaya cincin
  // terisi; fungsi pembersih membatalkan timer bila layar ditutup lebih awal.
  useEffect(() => { const t = setTimeout(() => setOff(C - (Math.min(score / 100, 1)) * C), 200); return () => clearTimeout(t); }, [C, score]);

  // Susunan tampilan: kartu hasil dengan judul "Asesmen Selesai", cincin skor (dua <circle>: latar abu-abu dan busur
  // berwarna), kotak vonis, tiga FeedbackCard memakai `result.feedback?.strengths` dan sejenisnya (`?.` aman bila
  // feedback tidak ada), lalu baris tombol langkah berikutnya. Pola `{kondisi && <elemen />}` menampilkan tombol bersyarat.
  return (
    <div className="w-full flex flex-col items-center opacity-0 animate-fade-up">
      <div className="w-full max-w-2xl glass-solid rounded-[2rem] p-8 md:p-10 relative overflow-hidden text-center">
        <h2 className="font-display text-3xl font-extrabold text-neutral-900 mb-2">Asesmen Selesai</h2>
        <p className="font-sans text-neutral-600 mb-10">Penilaian kesiapanmu dari isi jawaban tertulis. Ini perkiraan AI sebagai bahan refleksi, bukan keputusan perusahaan.</p>

        <div className="relative w-48 h-48 mx-auto flex items-center justify-center animate-float">
          <svg className="w-full h-full -rotate-90" viewBox="0 0 120 120" role="img" aria-label={`Skor kesiapan ${score} dari 100`}>
            <circle cx="60" cy="60" r={R} fill="none" stroke="#f5f5f5" strokeWidth="8" />
            <circle cx="60" cy="60" r={R} fill="none" stroke={ready ? "#10b981" : "#D9741A"} strokeWidth="8" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={off} style={{ transition: "stroke-dashoffset 1.4s cubic-bezier(0.16,1,0.3,1)" }} />
          </svg>
          <div className="absolute flex flex-col items-center">
            <span className="font-display text-4xl font-extrabold text-neutral-900">{score}%</span>
            <span className="text-xs font-bold mt-1" style={{ color: ready ? "#047857" : "#9a3412" }}>Kesiapan</span>
          </div>
        </div>

        <div className="mt-12 rounded-xl p-5 text-left" style={{ background: ready ? "#ecfdf5" : "#fff7ed", border: `1px solid ${ready ? "#a7f3d0" : "#fed7aa"}` }}>
          <h4 className="font-display font-bold mb-2" style={{ color: ready ? "#065f46" : "#9a3412" }}>{ready ? "Kamu sudah cukup siap untuk melamar" : "Masih ada yang bisa diperkuat"}</h4>
          <p className="font-sans text-sm leading-relaxed" style={{ color: ready ? "#047857" : "#9a3412" }}>
            {ready ? "Jawabanmu menunjukkan pemahaman yang baik tentang keberlanjutan. Langkah berikutnya: lihat lowongan yang cocok, lalu siapkan draf lamaranmu. Lamaran baru dikirim setelah kamu menyetujuinya." : "Hampir. Pelajari saran pengembangan di bawah, lalu coba lagi kapan saja. Ini bukan penolakan."}
          </p>
        </div>
      </div>

      <div className="w-full max-w-2xl grid md:grid-cols-3 gap-4 mt-5">
        <FeedbackCard title="Kekuatan" icon={<CheckCircle2 className="h-4 w-4 text-brand-emerald" />} items={result.feedback?.strengths} color="#10b981" />
        <FeedbackCard title="Perlu diperkuat" icon={<TrendingUp className="h-4 w-4 text-[#D9741A]" />} items={result.feedback?.gaps} color="#D9741A" />
        <FeedbackCard title="Pengembangan" icon={<GraduationCap className="h-4 w-4 text-[#0A5BE0]" />} items={result.feedback?.developmentPath} color="#0A5BE0" />
      </div>

      {/* Langkah berikutnya: tanpa ini pengguna selesai asesmen tanpa tahu harus ke mana */}
      <div className="mt-8 flex w-full max-w-2xl flex-col items-stretch gap-3 sm:flex-row sm:justify-center">
        <Link to="/jobs" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-neutral-900 px-8 text-sm font-bold text-white shadow-md transition-colors hover:bg-neutral-800">
          <Briefcase className="h-4 w-4" aria-hidden="true" /> Lihat lowongan yang cocok
        </Link>
        {job && safeJobUrl(job.external_url) && (
          <a href={safeJobUrl(job.external_url) ?? undefined} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 border-brand-emerald px-6 text-sm font-bold text-brand-emerald transition-colors hover:bg-emerald-50">
            Buka lowongan {job.title} (tab baru) <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </a>
        )}
        {!ready && (
          <Link to="/profile" className="inline-flex min-h-12 items-center justify-center rounded-xl border-2 border-neutral-300 px-6 text-sm font-bold text-neutral-800 transition-colors hover:bg-neutral-50">
            Perkuat profilku
          </Link>
        )}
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
  return (
    <div className="glass-solid rounded-3xl p-4">
      <div className="flex items-center gap-1.5 font-semibold text-sm mb-2">{icon}{title}</div>
      <ul className="space-y-1.5">
        {(items && items.length > 0 ? items : ["—"]).map((it, i) => (
          <li key={i} className="text-sm text-foreground/80 pl-3 relative"><span className="absolute left-0 top-1.5 h-1.5 w-1.5 rounded-sm" style={{ background: color }} />{it}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * src/routes/profile.tsx : halaman PROFIL SAYA (URL: /profile). Tempat pengguna mengisi data diri sekali, lalu data
 * itu dipakai untuk SEMUA lamaran: AI membuat surat dan CV hanya dari fakta di profil ini. Halaman berisi stepper lima
 * langkah (Profil Dasar, Pengalaman, Pendidikan dan skill dan penghargaan, Preferensi kerja, Periksa), pratinjau CV
 * di kolom kanan, kartu unggah CV untuk dilampirkan, kartu impor dari PDF (LinkedIn atau CV), dan kartu dokumen tambahan.
 *
 * ROUTING BERBASIS FILE
 * Nama file `profile.tsx` di src/routes otomatis menjadi URL `/profile` (daftar rute dibuat generator ke
 * src/routeTree.gen.ts, mirip routes/web.php Laravel tetapi tanpa ditulis tangan). `beforeLoad` bertindak seperti
 * middleware `auth`; `validateSearch` menyaring query string `?welcome=1` yang dikirim setelah daftar atau masuk
 * pertama (memicu banner sambutan).
 *
 * POSISI DI ALUR APPLIFY
 * Langkah 2 alur utama (login, lengkapi profil, cari lowongan di /jobs, Lamar dengan AI, setujui di /approvals).
 * Dipanggil dari: src/routes/login.tsx (tujuan sesudah daftar: /profile?welcome=1), menu aplikasi, dan banyak tautan "lengkapi profil".
 * Memanggil:
 *   - src/services/profileService.ts : `getFullProfile` dan create/update/delete pengalaman, pendidikan, skill, penghargaan
 *     (tabel Supabase; RLS memastikan tiap pengguna hanya melihat barisnya sendiri).
 *   - klien Supabase langsung untuk `profiles` (upsert profil dasar).
 *   - src/services/automationApi.ts : `getSettings` dan `updateSettings` (preferensi kerja disimpan di pengaturan agen lewat backend).
 *   - src/services/resumeService.ts : unggah, buka, hapus CV di Supabase Storage (bucket privat `resumes`).
 *   - src/components/profile/*.tsx : ProfileEditors (editor tiap bagian), LinkedInImportCard, ProfileDocumentsCard.
 *   - src/lib/profileForms.ts, profilePreferences.ts, profileWelcome.ts, linkedinImport.ts, resumeUpload.ts, onboarding.ts : logika murni.
 * Dites oleh: tests/profileForms.test.ts, tests/profileOnboarding.test.ts, tests/linkedinImportWiring.test.ts, dan lainnya
 * (beberapa membaca file ini sebagai teks, jadi komentar baru tidak boleh memuat pola yang dilarang tes).
 *
 * ANALOGI LARAVEL
 * Satu file = view Blade + beberapa Controller aksi (show, update, store, destroy) yang digabung. Stepper ~ form wizard
 * multi-langkah. `profileService.xxx()` ~ memanggil model Eloquent (`Profile::updateOrCreate`, `WorkExperience::create`, ...).
 *
 * DAFTAR ISI
 *   - isMockMode, Route, steps, slideInRight : konstanta, rute, daftar langkah, dan keyframes animasi (teks CSS).
 *   - ProfilePage : komponen halaman (state, pemuatan, simpan, CRUD per bagian, banner sambutan).
 *   - ResumeCard : kartu unggah, lihat, dan hapus CV (Supabase Storage).
 *   - Step1Basic : formulir profil dasar. Step4Preferences : preferensi kerja (gaji, tipe kerja, lokasi).
 *   - FinishedNextSteps : kotak sesudah "Simpan & Selesai". Step5Review : ringkasan untuk diperiksa.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kapan data tersimpan ke database?
 *   J: Dua cara. Pengalaman, pendidikan, skill, dan penghargaan tersimpan SEGERA saat tombol Simpan di kartunya ditekan
 *      (satu panggilan per perubahan). Profil dasar dan preferensi tersimpan lewat tombol Simpan atau Simpan dan Selesai
 *      (`handleSave`). Perubahan yang belum disimpan memicu peringatan sebelum tab ditutup.
 *   T: Kenapa preferensi tidak disimpan bila gagal dimuat?
 *   J: Bila gagal dimuat, preferensi di layar kosong. Menyimpannya akan menimpa nilai lama dengan kosong, jadi
 *      penyimpanan preferensi ditahan sampai pemuatan berhasil (`prefsState`).
 *   T: Apa fungsi CV yang diunggah?
 *   J: Dilampirkan agen saat mengisi formulir lowongan. Berkas disimpan di Storage privat; yang dibuka lewat tautan bertanda
 *      tangan sementara (signed URL, berlaku 60 detik). Hanya PDF yang bisa dibaca otomatis untuk pratinjau profil, dan
 *      hanya bila pengguna mencentang persetujuan memakai layanan AI.
 *   T: Apa itu mode demo?
 *   J: Bila VITE_MOCK_MODE="true", halaman memakai data contoh dan tidak memanggil database atau backend.
 */

// createFileRoute = membuat rute berbasis file; redirect = mengalihkan halaman; Link = tautan internal tanpa muat ulang halaman.
import { createFileRoute, redirect, Link } from "@tanstack/react-router";
// Klien Supabase bersama (login, tabel, storage). Di sini dipakai untuk memeriksa sesi dan menulis tabel `profiles`.
import { supabase } from "@/lib/supabase";
// Kerangka halaman aplikasi (menu samping dan kepala).
import AppShell from "@/components/app/AppShell";
// Ikon dari pustaka lucide-react.
import { FileCheck2, ChevronRight, ChevronLeft, Loader2, Save, Briefcase, GraduationCap, Award, Wrench, Target, CheckCircle2, AlertCircle, User, MapPin, Phone, Link2, Mail, Calendar, DollarSign, Clock, Layers, Sparkles, Paperclip, Eye, RefreshCw, Trash2, Upload, Trophy } from "lucide-react";
// Hook React. useState = variabel yang bila berubah menggambar ulang layar; useEffect = kode sesudah render dan saat
// dependensi berubah; useCallback = menyimpan fungsi agar identitasnya tetap sama; useRef = kotak penyimpan yang tidak memicu gambar ulang.
import { useState, useEffect, useCallback, useRef } from "react";
// useAuth = sesi login saat ini (user dengan id dan email).
import { useAuth } from "@/contexts/AuthContext";
// Komponen kotak centang gaya shadcn/ui.
import { Checkbox } from "@/components/ui/checkbox";
// Data contoh untuk mode demo (VITE_MOCK_MODE). Pengguna sungguhan memulai dari kosong.
// Sample profile data is only used in the explicit demo mode (VITE_MOCK_MODE=true). A real user starts empty.
import {
  mockProfile as mockProfileData,
  mockWorkExperiences,
  mockEducation,
  mockCertifications,
  mockAchievements,
  mockUserSkills,
} from "@/mocks/mockData";
// profileService = akses data profil: getFullProfile dan operasi tambah, ubah, hapus tiap bagian.
import { profileService } from "@/services/profileService";
// automationApi = pembungkus panggilan HTTP ke backend Fastify (di sini untuk membaca dan menyimpan pengaturan agen).
import { automationApi } from "@/services/automationApi";
// Layar galat dengan tombol Coba lagi.
import { ErrorState } from "@/components/ErrorState";
// describeError / describeApiError = mengubah galat menjadi pesan Indonesia yang ramah pengguna.
import { describeError } from "@/lib/authErrors";
import { describeApiError } from "@/lib/apiErrors";
// Aturan unggah CV: tipe berkas yang diterima, label berkas, dan tipe referensi CV.
import { RESUME_ACCEPT, resumeFileLabel, type ResumeRef } from "@/lib/resumeUpload";
// resumeService = unggah, baca, buka (signed URL), dan hapus CV; ResumeError = galat khusus unggahan.
import { getResume, uploadResume, removeResume, openResume, ResumeError } from "@/services/resumeService";
// WELCOME_STEPS = daftar langkah di banner sambutan.
import { WELCOME_STEPS } from "@/lib/onboarding";
// Aturan banner sambutan dan pengingat: teks, kunci localStorage, pembaca dan penulis penanda, serta penentu mode banner.
import {
  REMINDER_CLOSE_LABEL,
  REMINDER_DISMISSED_KEY,
  REMINDER_HEADING,
  REMINDER_LEAD,
  WELCOME_CLOSE_LABEL,
  WELCOME_CV_LINE,
  WELCOME_HEADING,
  WELCOME_LEAD,
  WELCOME_NO_SEND_LINE,
  WELCOME_SEEN_KEY,
  browserStore,
  readFlag,
  welcomeMode,
  writeFlag,
} from "@/lib/profileWelcome";
// Aturan murni preferensi kerja: nilai awal, pilihan tipe kerja, konversi dari dan ke format pengaturan, validasi, tombol pilihan ganda.
import {
  EMPTY_PREFERENCES,
  WORK_TYPE_OPTIONS,
  preferencesFromSettings,
  preferencesToSettings,
  toggleInList,
  validatePreferences,
  type PreferencesErrors,
  type PreferencesForm,
} from "@/lib/profilePreferences";
// Editor tiap bagian profil (pengalaman, pendidikan, skill, penghargaan): formulir tambah, ubah, hapus.
import { ExperienceEditor, EducationEditor, SkillsEditor, AchievementEditor } from "@/components/profile/ProfileEditors";
// Kartu impor profil dari PDF (profil LinkedIn atau CV) lewat backend dan AI; LinkedInImportHandle = antarmuka untuk dipicu dari kartu CV lewat ref.
import LinkedInImportCard, { type LinkedInImportHandle } from "@/components/profile/LinkedInImportCard";
// Kartu dokumen tambahan.
import ProfileDocumentsCard from "@/components/profile/ProfileDocumentsCard";
// Aturan impor PDF: teks persetujuan AI, petunjuk, penambal profil dasar, dan penentu apakah berkas boleh dibaca otomatis.
import { AI_CV_CONSENT_TEXT, RESUME_IMPORT_HINT, applyProfilePatch, cvImportEligibility, type CommitResult } from "@/lib/linkedinImport";
// Aturan murni formulir profil: pembentuk baris `profiles`, pemeriksa kekurangan profil, pengurut daftar, teks kotak "selesai", dan tipe baris.
import {
  achievementDetails,
  buildProfileRow,
  formatMonthYear,
  profileGaps,
  saveHintFor,
  TITLE_FIELD_HINT,
  TITLE_FIELD_LABEL,
  TITLE_FIELD_PLACEHOLDER,
  FINISHED_INCOMPLETE_ACTION,
  FINISHED_INCOMPLETE_HEADING,
  FINISHED_INCOMPLETE_LEAD,
  FINISHED_COMPLETE_HEADING,
  finishedKind,
  sortAchievements,
  sortExperiences,
  sortEducation,
  sortSkills,
  EMPLOYMENT_TYPES,
  type AchievementRow,
  type EducationRow,
  type ExperienceRow,
  type SkillRow,
} from "@/lib/profileForms";
// toast dari pustaka sonner = notifikasi kecil di pojok layar.
import { toast } from "sonner";
// Konversi gaji: numberToText (angka ke teks) dan parseIndonesianSalary (teks berformat Indonesia ke angka).
import { numberToText, parseIndonesianSalary } from "@/lib/settingsForm";
// loginSearchWithRedirect = menyusun `?redirect=<alamat asal>` agar sesudah login pengguna kembali ke halaman ini.
import { loginSearchWithRedirect } from "@/lib/authRedirect";

// isMockMode : true bila build memakai data demo (VITE_MOCK_MODE="true"). Dibaca saat dipanggil.
const isMockMode = () => import.meta.env.VITE_MOCK_MODE === "true";

/**
 * Route : rute `/profile`. `beforeLoad` memeriksa sesi login (kecuali mode demo) dan mengalihkan ke /login bila tidak
 * ada; `head` mengatur judul tab; `validateSearch` menyaring query string menjadi `{ welcome?: 1 }` (hanya `welcome=1`
 * yang diterima, selain itu objek kosong); `component` = ProfilePage.
 */
export const Route = createFileRoute("/profile")({
  beforeLoad: async ({ location }) => {
    if (isMockMode()) return;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw redirect({ to: "/login", search: loginSearchWithRedirect(location) });
  },
  head: () => ({ meta: [{ title: "Profil — Applify" }] }),
  // `?welcome=1` dikirim setelah daftar atau masuk pertama saat profil masih kosong (lihat lib/onboarding.ts).
  validateSearch: (search: Record<string, unknown>): { welcome?: 1 } =>
    search.welcome === 1 || search.welcome === "1" || search.welcome === true ? { welcome: 1 } : {},
  component: ProfilePage,
});

// steps : lima langkah stepper. `optional: true` berarti langkah boleh dilewati (hanya Preferensi).
const steps = [
  { id: 1, label: "Profil Dasar", icon: User, optional: false },
  { id: 2, label: "Pengalaman", icon: Briefcase, optional: false },
  { id: 3, label: "Pendidikan", icon: GraduationCap, optional: false },
  { id: 4, label: "Preferensi", icon: Target, optional: true },
  { id: 5, label: "Periksa", icon: CheckCircle2, optional: false },
];

// slideInRight : teks CSS berisi keyframes animasi (geser, muncul, denyut), disisipkan ke halaman lewat elemen <style>.
// Keyframes for smooth animations
const slideInRight = `
  @keyframes slideInRight {
    from { opacity: 0; transform: translateX(30px); }
    to { opacity: 1; transform: translateX(0); }
  }
  @keyframes slideInLeft {
    from { opacity: 0; transform: translateX(-30px); }
    to { opacity: 1; transform: translateX(0); }
  }
  @keyframes fadeInUp {
    from { opacity: 0; transform: translateY(15px); }
    to { opacity: 1; transform: translateY(0); }
  }
  @keyframes pulse-ring {
    0% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(3, 103, 252, 0.4); }
    70% { transform: scale(1); box-shadow: 0 0 0 8px rgba(3, 103, 252, 0); }
    100% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(3, 103, 252, 0); }
  }
  @keyframes float {
    0%, 100% { transform: translateY(0px); }
    50% { transform: translateY(-5px); }
  }
`;

/**
 * ProfilePage : komponen halaman /profile.
 *
 * Tanpa props. Mengembalikan JSX (AppShell berisi banner, kartu CV, kartu impor, stepper di kiri, pratinjau di kanan).
 *
 * State utama (useState): step (langkah aktif 1-5), formData (profil dasar), workExps, educations, certs, achievements,
 * userSkills (daftar dari database), preferences dan prefsState (preferensi kerja dan status pemuatannya), savedFormJson
 * dan savedPrefsJson (salinan terakhir yang tersimpan, dipakai mendeteksi perubahan), openEditors (editor yang sedang terbuka).
 *
 * Alur kerja:
 *   1. Saat user tersedia, `getFullProfile` memuat semua bagian profil dan `getSettings` memuat preferensi.
 *   2. Pengguna mengedit; tiap simpan di editor langsung memanggil profileService.
 *   3. `handleSave` memvalidasi profil dasar dan preferensi, lalu `upsert` ke `profiles` dan `updateSettings` ke backend.
 *   4. `handleFinish` menyimpan lalu menampilkan kotak langkah lanjut ke /jobs.
 *   5. Impor PDF memanggil `handleImported`, yang menambal kolom kosong dan memuat ulang daftar.
 *
 * Efek samping : menulis tabel profil, memanggil backend, localStorage (banner), pendengar `beforeunload`.
 * Kalau diubah: menghapus pengecekan `prefsState` pada handleSave membuat preferensi kosong menimpa nilai lama bila
 * pemuatan gagal; menghapus peringatan beforeunload membuat perubahan yang belum disimpan hilang diam-diam.
 */
function ProfilePage() {
    // `useAuth()` memberi `user` (bisa kosong sebentar saat sesi dibaca). `Route.useSearch()` membaca query string yang sudah disaring (`welcome`).
  const { user } = useAuth();
  const { welcome } = Route.useSearch();
    // BANNER SAMBUTAN: state di bawah ini mengingat apakah banner sudah dilihat atau ditutup. `useState(() => ...)` = nilai awal
    // dihitung sekali (bentuk fungsi), di sini membaca localStorage.
  // Banner penuh hanya sekali: status "sudah dilihat" disimpan di localStorage dan ditulis begitu banner tampil.
  const [welcomeSeenAtMount] = useState(() => readFlag(browserStore(), WELCOME_SEEN_KEY));
  const [welcomeOpen, setWelcomeOpen] = useState(true);
  const [reminderClosed, setReminderClosed] = useState(() => readFlag(browserStore(), REMINDER_DISMISSED_KEY));
  // Pratinjau CV dilipat di ponsel (satu kolom); di layar lebar selalu terbuka.
  const [previewOpen, setPreviewOpen] = useState(false);
  // Kartu impor dipicu juga oleh unggahan CV (PDF) di kartu CV untuk Dilampirkan: satu unggahan, satu impor.
  const importRef = useRef<LinkedInImportHandle>(null);
  const [step, setStep] = useState(1);
  const [direction, setDirection] = useState<'next' | 'prev'>('next');
  const [animKey, setAnimKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // true setelah "Simpan & Selesai" berhasil: menampilkan langkah lanjut (cari lowongan)
  const [finished, setFinished] = useState(false);
  
    // formData : isian profil dasar (Step1Basic). Semua string kecuali experience_years (angka).
  // Form states
  const [formData, setFormData] = useState({
    full_name: "",
    current_title: "",
    location: "",
    experience_years: 0,
    phone: "",
    email: "",
    linkedin_url: "",
    portfolio_url: "",
  });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

    // Daftar tiap bagian profil. Nilai awal fungsi `() => (isMockMode() ? [...contoh] : [])` : contoh hanya di mode demo.
  // Real accounts start empty and fill these from the database; the sample rows are demo mode only.
  const [workExps, setWorkExps] = useState<any[]>(() => (isMockMode() ? [...mockWorkExperiences] : []));
  const [educations, setEducations] = useState<any[]>(() => (isMockMode() ? [...mockEducation] : []));
  const [certs, setCerts] = useState<any[]>(() => (isMockMode() ? [...mockCertifications] : []));
  // Penghargaan dan publikasi (tabel achievements): diedit di langkah 3, dipakai juga untuk mendeteksi duplikat saat impor PDF LinkedIn.
  const [achievements, setAchievements] = useState<any[]>(() => (isMockMode() ? [...mockAchievements] : []));
  const [userSkills, setUserSkills] = useState<any[]>(() => (isMockMode() ? [...mockUserSkills] : []));
  // Preferensi langkah 4 disimpan ke user_automation_settings (lewat server otomasi). 'failed' = belum bisa
  // dimuat, dan dalam keadaan itu preferensi tidak ikut disimpan supaya tidak menimpa nilai lama dengan kosong.
  const [preferences, setPreferences] = useState<PreferencesForm>(() =>
    isMockMode()
      ? { desired_salary: 40000000, current_ctc: 30000000, notice_period: 30, job_types: ["full-time"], work_types: ["hybrid"], search_location: "Jakarta" }
      : EMPTY_PREFERENCES,
  );
  const [prefsState, setPrefsState] = useState<"loading" | "ready" | "failed">(isMockMode() ? "ready" : "loading");
  const [prefsError, setPrefsError] = useState("");
  const [prefErrors, setPrefErrors] = useState<PreferencesErrors>({});
  const [savedFormJson, setSavedFormJson] = useState<string | null>(null);
  const [savedPrefsJson, setSavedPrefsJson] = useState<string | null>(null);
    // Pelacakan editor yang sedang terbuka (kunci "exp", "edu", "skill", "ach"). `setEditorOpen` tidak membuat objek baru bila nilainya
    // sama (mencegah gambar ulang berlebih). hasOpenEditor true bila ada editor terbuka; dipakai menahan pindah langkah dan mengaktifkan peringatan tutup tab.
  const [openEditors, setOpenEditors] = useState<Record<string, boolean>>({});
  const setEditorOpen = useCallback((key: string, open: boolean) => {
    setOpenEditors((prev) => (prev[key] === open ? prev : { ...prev, [key]: open }));
  }, []);
  const onExpEditing = useCallback((open: boolean) => setEditorOpen("exp", open), [setEditorOpen]);
  const onEduEditing = useCallback((open: boolean) => setEditorOpen("edu", open), [setEditorOpen]);
  const onSkillEditing = useCallback((open: boolean) => setEditorOpen("skill", open), [setEditorOpen]);
  const onAchEditing = useCallback((open: boolean) => setEditorOpen("ach", open), [setEditorOpen]);
  const hasOpenEditor = Object.values(openEditors).some(Boolean);

    // loadPreferences : membaca preferensi kerja dari backend (pengaturan agen) lalu mengubahnya ke bentuk formulir. Status "loading",
    // "ready", atau "failed" menentukan tampilan Step4Preferences dan apakah preferensi boleh disimpan.
  const loadPreferences = useCallback(async () => {
    if (isMockMode()) return;
    setPrefsState("loading");
    setPrefsError("");
    try {
      const settings = await automationApi.getSettings();
      const loaded = preferencesFromSettings(settings as Record<string, unknown>);
      setPreferences(loaded);
      setSavedPrefsJson(JSON.stringify(loaded));
      setPrefsState("ready");
    } catch (err) {
      setPrefsError(describeApiError(err, "Preferensi kerjamu belum bisa dimuat."));
      setPrefsState("failed");
    }
  }, []);

    // Efek pemuatan profil: jalan saat `user` atau `reloadKey` berubah (tombol Coba lagi menaikkan reloadKey). Fungsi dalam
    // `loadProfile` async karena efek tidak boleh async langsung. Mode demo memakai data contoh. `finally` selalu mematikan layar Memuat.
  useEffect(() => {
    async function loadProfile() {
      if (isMockMode()) {
        const data = mockProfileData;
        const loaded = {
          full_name: data.full_name || "",
          current_title: data.current_title || "",
          location: data.location || "",
          experience_years: data.experience_years || 0,
          phone: data.phone || "",
          email: "demo@applify.id",
          linkedin_url: data.linkedin_url || "",
          portfolio_url: data.portfolio_url || "",
        };
        setFormData(loaded);
        setSavedFormJson(JSON.stringify(loaded));
        setLoading(false);
        return;
      }

      try {
        setLoadError("");
        const full = await profileService.getFullProfile(user!.id);
        const d = full.profile || {};
        const loaded = {
          full_name: d.full_name || "",
          current_title: d.current_title || "",
          location: d.location || "",
          experience_years: d.experience_years || 0,
          phone: d.phone || "",
          email: user?.email || "",
          linkedin_url: d.linkedin_url || "",
          portfolio_url: d.portfolio_url || "",
        };
        setFormData(loaded);
        setSavedFormJson(JSON.stringify(loaded));
        setWorkExps(full.workExperiences);
        setEducations(full.education);
        setCerts(full.certifications);
        setAchievements(full.achievements);
        setUserSkills(full.skills);
      } catch (err: any) {
        console.error("Error loading profile:", err);
        setLoadError(describeError(err, "Profil belum bisa dimuat."));
      } finally {
        setLoading(false);
      }
    }
    if (user) loadProfile();
  }, [user, reloadKey]);

    // hasUnsavedChanges : true bila isian sekarang berbeda dari salinan terakhir yang tersimpan (dibandingkan lewat JSON.stringify).
  const hasUnsavedChanges =
    (savedFormJson !== null && JSON.stringify(formData) !== savedFormJson) ||
    (savedPrefsJson !== null && JSON.stringify(preferences) !== savedPrefsJson);

    // Efek peringatan sebelum tab ditutup: pemasang pendengar `beforeunload` hanya selama ada perubahan atau editor terbuka;
    // fungsi pembersih (return) melepasnya.
  useEffect(() => {
    if (!hasUnsavedChanges && !hasOpenEditor) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasUnsavedChanges, hasOpenEditor]);

    // Memuat preferensi sekali saat user tersedia.
  useEffect(() => {
    if (user) loadPreferences();
  }, [user, loadPreferences]);

    // changeStep : pindah langkah stepper. Ditolak bila langkah sama atau di luar 1-5, atau bila pindah dari langkah 2 atau 3 saat
    // masih ada formulir item yang terbuka (toast menyuruh menyimpan atau membatalkannya dulu). Mengatur arah animasi dan menyembunyikan kotak "selesai".
  const changeStep = (newStep: number, dir: 'next' | 'prev') => {
    if (newStep === step || newStep < 1 || newStep > steps.length) return;
    if ((step === 2 || step === 3) && hasOpenEditor) {
      toast.error("Simpan atau batalkan formulir item yang masih terbuka dulu sebelum pindah langkah.");
      return;
    }
    setDirection(dir);
    setAnimKey(prev => prev + 1);
    setStep(newStep);
    setFinished(false);
  };

    // handleSave (di bawah): menyimpan profil dasar dan preferensi. Langkah: (1) bangun baris `profiles` lewat buildProfileRow dan
    // kembali ke langkah 1 bila ada galat; (2) validasi preferensi dan kembali ke langkah 4 bila ada galat; (3) upsert ke `profiles`
    // (padanan SQL: INSERT ... ON CONFLICT (id) DO UPDATE); (4) simpan preferensi lewat backend hanya bila prefsState "ready";
    // (5) perbarui salinan tersimpan. Mengembalikan true bila semuanya tersimpan.
  // Menyimpan profil dasar dan preferensi. Mengembalikan true bila semuanya tersimpan.
  const handleSave = async (): Promise<boolean> => {
    const built = buildProfileRow(formData);
    if (!built.ok) {
      setFormErrors(built.errors as Record<string, string>);
      setDirection('prev');
      setAnimKey(prev => prev + 1);
      setStep(1);
      toast.error("Periksa kolom profil dasar yang ditandai merah.");
      return false;
    }
    // Dari prefErrors hanya galat format gaji (dipasang saat mengetik) yang dibawa; galat lain dihitung ulang supaya
    // kolom yang sudah dibetulkan tidak terus memblokir simpan.
    const salaryParseErrors: typeof prefErrors = {};
    if (prefErrors.desired_salary) salaryParseErrors.desired_salary = prefErrors.desired_salary;
    if (prefErrors.current_ctc) salaryParseErrors.current_ctc = prefErrors.current_ctc;
    const prefProblems = { ...validatePreferences(preferences), ...salaryParseErrors };
    if (Object.keys(prefProblems).length > 0) {
      setPrefErrors(prefProblems);
      setDirection('next');
      setAnimKey(prev => prev + 1);
      setStep(4);
      toast.error("Periksa kolom preferensi yang ditandai merah.");
      return false;
    }
    setFormErrors({});
    setPrefErrors({});
    setSaving(true);
    try {
      if (!isMockMode()) {
        // Only real columns of `profiles`: `email` belongs to the login account, not to this table.
        const { error } = await supabase.from("profiles").upsert({
          id: user?.id,
          ...built.row,
          updated_at: new Date().toISOString(),
        });
        if (error) throw error;
      }
    } catch (err: any) {
      toast.error(`Profil belum tersimpan. ${describeError(err, "Coba lagi.")}`);
      setSaving(false);
      return false;
    }

    // Profil sudah tersimpan; preferensi disimpan terpisah supaya galatnya bisa dijelaskan sendiri.
    if (!isMockMode()) {
      if (prefsState !== "ready") {
        toast.warning(
          prefsState === "loading"
            ? "Profil tersimpan. Preferensi kerja masih dimuat, tunggu sebentar lalu tekan Simpan lagi."
            : "Profil tersimpan, tetapi preferensi kerja belum disimpan karena belum bisa dimuat. Buka langkah Preferensi lalu muat ulang.",
        );
        setSaving(false);
        return false;
      }
      try {
        await automationApi.updateSettings(preferencesToSettings(preferences));
      } catch (err) {
        toast.error(`Profil tersimpan, tetapi preferensi kerja belum. ${describeApiError(err, "Coba simpan lagi.")}`);
        setSaving(false);
        return false;
      }
    }
    toast.success("Profil dan preferensi tersimpan.");
    setSavedFormJson(JSON.stringify(formData));
    setSavedPrefsJson(JSON.stringify(preferences));
    setSaving(false);
    return true;
  };

    // handleFinish : tombol "Simpan & Selesai"; bila handleSave sukses, tampilkan kotak langkah lanjut.
  const handleFinish = async () => {
    if (await handleSave()) setFinished(true);
  };

    // handleImported (di bawah): dipanggil kartu impor sesudah pengguna menyetujui impor PDF. Menambal hanya kolom profil dasar yang
    // kosong; di mode demo menambahkan baris yang dibuat di memori; selain itu memuat ulang semua bagian dari database.
  // Sesudah impor PDF LinkedIn: ambil ulang daftar dari database (mode demo: tambahkan baris yang dibuat di memori)
  // dan isi hanya kolom profil dasar yang masih kosong, supaya ketikan yang belum disimpan tidak tertimpa.
  const handleImported = useCallback(async (result: CommitResult) => {
    setFormData((prev) => applyProfilePatch(prev, result.profilePatch));
    if (isMockMode()) {
      setWorkExps((prev) => [...(result.created.experiences as any[]), ...prev]);
      setEducations((prev) => [...(result.created.education as any[]), ...prev]);
      setCerts((prev) => [...(result.created.certifications as any[]), ...prev]);
      setAchievements((prev) => [
        ...(result.created.achievements as any[]),
        ...prev.map((a) => {
          const fill = result.filled.achievements.find((f) => f.id === a.id);
          return fill ? { ...a, ...fill.patch } : a;
        }),
      ]);
      setUserSkills((prev) => [...(result.created.skills as any[]), ...prev]);
      return;
    }
    const full = await profileService.getFullProfile(user!.id);
    setWorkExps(full.workExperiences);
    setEducations(full.education);
    setCerts(full.certifications);
    setAchievements(full.achievements);
    setUserSkills(full.skills);
  }, [user]);

    // CRUD tiap bagian profil. Pola sama untuk pengalaman, pendidikan, penghargaan, dan skill: fungsi `saveXxx(row, id)` (id null =
    // tambah baru, selain itu ubah) memanggil profileService, lalu memperbarui daftar lokal (ganti baris lama atau taruh baris
    // baru di depan) dan memberi toast; `deleteXxx(id)` menghapus lalu menyaring daftar lokal. Di mode demo tidak ada panggilan
    // database dan id dibuat acak oleh newMockId.
  // ---- Experience / education / skills: each change is saved right away (no "Simpan" needed) ----
  const newMockId = (prefix: string) => `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  const saveExperience = useCallback(async (row: ExperienceRow, id: string | null) => {
    let saved: any;
    if (isMockMode()) {
      saved = { ...(workExps.find((x) => x.id === id) ?? {}), ...row, id: id ?? newMockId("exp"), user_id: user?.id };
    } else {
      const res = id ? await profileService.updateWorkExperience(id, row) : await profileService.createWorkExperience(row);
      if (res.error) throw new Error(res.error.message);
      saved = res.data;
    }
    setWorkExps((prev) => (id ? prev.map((x) => (x.id === id ? saved : x)) : [saved, ...prev]));
    toast.success(id ? "Pengalaman diperbarui." : "Pengalaman ditambahkan.");
  }, [user, workExps]);

  const deleteExperience = useCallback(async (id: string) => {
    if (!isMockMode()) {
      const res = await profileService.deleteWorkExperience(id);
      if (res.error) { toast.error(`Belum terhapus. ${describeError(res.error, "Coba lagi.")}`); return; }
    }
    setWorkExps((prev) => prev.filter((x) => x.id !== id));
    toast.success("Pengalaman dihapus.");
  }, []);

  const saveEducation = useCallback(async (row: EducationRow, id: string | null) => {
    let saved: any;
    if (isMockMode()) {
      saved = { ...(educations.find((x) => x.id === id) ?? {}), ...row, id: id ?? newMockId("edu"), user_id: user?.id };
    } else {
      const res = id ? await profileService.updateEducation(id, row) : await profileService.createEducation(row);
      if (res.error) throw new Error(res.error.message);
      saved = res.data;
    }
    setEducations((prev) => (id ? prev.map((x) => (x.id === id ? saved : x)) : [saved, ...prev]));
    toast.success(id ? "Pendidikan diperbarui." : "Pendidikan ditambahkan.");
  }, [user, educations]);

  const deleteEducation = useCallback(async (id: string) => {
    if (!isMockMode()) {
      const res = await profileService.deleteEducation(id);
      if (res.error) { toast.error(`Belum terhapus. ${describeError(res.error, "Coba lagi.")}`); return; }
    }
    setEducations((prev) => prev.filter((x) => x.id !== id));
    toast.success("Pendidikan dihapus.");
  }, []);

  const saveAchievement = useCallback(async (row: AchievementRow, id: string | null) => {
    let saved: any;
    if (isMockMode()) {
      saved = { ...(achievements.find((x) => x.id === id) ?? {}), ...row, id: id ?? newMockId("ach"), user_id: user?.id };
    } else {
      const res = id ? await profileService.updateAchievement(id, row) : await profileService.createAchievement(row);
      if (res.error) throw new Error(res.error.message);
      saved = res.data;
    }
    setAchievements((prev) => (id ? prev.map((x) => (x.id === id ? saved : x)) : [saved, ...prev]));
    toast.success(id ? "Penghargaan atau publikasi diperbarui." : "Penghargaan atau publikasi ditambahkan.");
  }, [user, achievements]);

  const deleteAchievement = useCallback(async (id: string) => {
    if (!isMockMode()) {
      const res = await profileService.deleteAchievement(id);
      if (res.error) { toast.error(`Belum terhapus. ${describeError(res.error, "Coba lagi.")}`); return; }
    }
    setAchievements((prev) => prev.filter((x) => x.id !== id));
    toast.success("Penghargaan atau publikasi dihapus.");
  }, []);

  const saveSkill = useCallback(async (row: SkillRow, id: string | null) => {
    let saved: any;
    if (isMockMode()) {
      saved = { ...(userSkills.find((x) => x.id === id) ?? {}), ...row, id: id ?? newMockId("sk"), user_id: user?.id };
    } else {
      const res = id ? await profileService.updateSkill(id, row) : await profileService.createSkill(row);
      if (res.error) throw new Error(res.error.message);
      saved = res.data;
    }
    setUserSkills((prev) => (id ? prev.map((x) => (x.id === id ? saved : x)) : [saved, ...prev]));
    toast.success(id ? "Skill diperbarui." : "Skill ditambahkan.");
  }, [user, userSkills]);

  const deleteSkill = useCallback(async (id: string) => {
    if (!isMockMode()) {
      const res = await profileService.deleteSkill(id);
      if (res.error) { toast.error(`Belum terhapus. ${describeError(res.error, "Coba lagi.")}`); return; }
    }
    setUserSkills((prev) => prev.filter((x) => x.id !== id));
    toast.success("Skill dihapus.");
  }, []);

    // Menandai banner sambutan sudah dilihat begitu ia tampil (supaya hanya tampil penuh sekali).
  useEffect(() => {
    // Tampil penuh sekali saja: tandai sudah dilihat begitu banner muncul.
    if (welcome === 1 && !welcomeSeenAtMount) writeFlag(browserStore(), WELCOME_SEEN_KEY);
  }, [welcome, welcomeSeenAtMount]);

    // Layar pemuatan awal.
  if (loading) {
    return (
      <AppShell>
        <div className="flex items-center justify-center h-[60vh]">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      </AppShell>
    );
  }

    // Nilai turunan untuk tampilan: nama tampil (nama lengkap atau bagian email sebelum tanda "at"), kelas animasi, dan kekurangan profil
    // untuk draf AI (hanya dihitung setelah profil selesai dimuat agar pengingat tidak berkedip).
  const displayName = formData.full_name || user?.email?.split("@")[0] || "User";
  const animClass = direction === 'next' ? 'animate-slide-right' : 'animate-slide-left';

  // Kurang apa untuk draf AI: dihitung hanya setelah profil selesai dimuat, supaya pengingat tidak berkedip.
  const profileMissing = loading || loadError
    ? []
    : profileGaps({
        full_name: formData.full_name,
        current_title: formData.current_title,
        skills: userSkills.length,
        experiences: workExps.length,
        education: educations.length,
      }).missing;
    // bannerMode : "full" (sambutan penuh sekali), "reminder" (pengingat ringkas selama profil belum lengkap), atau tidak tampil.
  const bannerMode = welcomeMode({
    welcomeParam: welcome === 1,
    seen: welcomeSeenAtMount,
    reminderDismissed: reminderClosed,
    incomplete: profileMissing.length > 0,
  });
  const showFullWelcome = bannerMode === "full" && welcomeOpen;
  const showReminder = bannerMode === "reminder";

  const closeWelcome = () => {
    writeFlag(browserStore(), WELCOME_SEEN_KEY);
    setWelcomeOpen(false);
  };
  const closeReminder = () => {
    writeFlag(browserStore(), REMINDER_DISMISSED_KEY);
    setReminderClosed(true);
  };

    // STRUKTUR TAMPILAN (JSX di bawah): kepala halaman dengan penanda "Ada perubahan belum disimpan"; banner sambutan atau
    // pengingat; ErrorState bila gagal memuat; kartu CV (ResumeCard) dan kartu impor (LinkedInImportCard); dua kolom:
    // KIRI stepper dan isi langkah (Step1Basic, ExperienceEditor, tiga editor di langkah 3, Step4Preferences, Step5Review)
    // dengan tombol Kembali, Simpan, Lanjut atau Simpan dan Selesai; KANAN pratinjau CV hidup, kartu CV, dan dokumen tambahan.
  return (
    <AppShell>
      <style>{slideInRight}</style>

      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold">Profil Saya</h1>
          <p className="text-muted-foreground text-sm mt-1">Isi sekali, dipakai untuk semua lamaran.</p>
        </div>
        {(hasUnsavedChanges || hasOpenEditor) && (
          <div role="status" className="inline-flex items-center gap-2 rounded-xl border-2 border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Ada perubahan belum disimpan</span>
            {hasUnsavedChanges && (
              <button
                type="button"
                disabled={saving}
                onClick={() => { void handleSave(); }}
                className="min-h-11 px-2 font-semibold text-[#0A5BE0] underline underline-offset-2 disabled:opacity-50"
              >
                Simpan sekarang
              </button>
            )}
          </div>
        )}
      </header>

      {/* Banner sambutan: penuh sekali (daftar atau masuk pertama), sesudah itu pengingat ringkas selama profil belum lengkap */}
      {showFullWelcome && (
        <section aria-labelledby="welcome-heading" className="mb-6 rounded-2xl border-2 border-[#0A5BE0]/30 bg-[#0A5BE0]/5 p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="welcome-heading" className="text-lg font-bold">{WELCOME_HEADING}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{WELCOME_LEAD}</p>
            </div>
            <button
              type="button"
              onClick={closeWelcome}
              className="min-h-11 shrink-0 rounded-lg px-3 text-sm font-medium text-[#0A5BE0] hover:bg-[#0A5BE0]/10"
            >
              {WELCOME_CLOSE_LABEL}
            </button>
          </div>
          <p className="mt-3 text-sm font-semibold">{WELCOME_CV_LINE}</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
            {WELCOME_STEPS.map((t) => <li key={t}>{t}</li>)}
          </ol>
          <p className="mt-3 text-xs text-muted-foreground">{WELCOME_NO_SEND_LINE}</p>
        </section>
      )}
      {showReminder && (
        <section aria-labelledby="profile-reminder-heading" data-testid="profile-reminder" className="mb-6 flex items-start justify-between gap-3 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4">
          <div>
            <h2 id="profile-reminder-heading" className="text-sm font-bold text-amber-900">{REMINDER_HEADING}</h2>
            <p className="mt-1 text-xs text-amber-900">
              {REMINDER_LEAD} {profileMissing.map((m) => m.replace(/\.$/, "")).join("; ")}.
            </p>
          </div>
          <button
            type="button"
            onClick={closeReminder}
            className="min-h-11 shrink-0 rounded-lg px-3 text-sm font-medium text-amber-900 hover:bg-amber-100"
          >
            {REMINDER_CLOSE_LABEL}
          </button>
        </section>
      )}

      {loadError && (
        <ErrorState
          className="mb-4"
          title="Profil belum bisa dimuat"
          message={`${loadError} Data yang tampil di bawah belum tentu lengkap.`}
          onRetry={() => { setLoading(true); setReloadKey((k) => k + 1); }}
        />
      )}

      {/* Aksi pertama: satu titik unggah CV. Impor PDF LinkedIn jadi opsi kedua di bawahnya. */}
      {user && (
        <div className="mb-6">
          <ResumeCard userId={user.id} onUploaded={(file, consented) => { void importRef.current?.startFromCv(file, consented); }} />
        </div>
      )}

      {user && (
        <LinkedInImportCard
          ref={importRef}
          secondary
          userId={user.id}
          existing={{ basic: formData, experiences: workExps, education: educations, certifications: certs, achievements, skills: userSkills }}
          disabledReason={loadError ? "Profilmu belum termuat penuh, jadi data yang sudah ada belum bisa dicek. Muat ulang profil dulu." : undefined}
          onImported={handleImported}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        {/* LEFT: Form Card */}
        <div className="glass rounded-2xl p-5 md:p-6 overflow-hidden">
          
          {/* Stepper: nama langkah terlihat di bawah ikon */}
          <ol aria-label="Langkah mengisi profil" className="mb-6 grid grid-cols-5">
            {steps.map((s, i) => {
              const Icon = s.icon;
              const isActive = step === s.id;
              const isCompleted = step > s.id;
              return (
                <li key={s.id} className="relative flex flex-col items-center">
                  {i < steps.length - 1 && (
                    <div aria-hidden="true" className={`absolute left-1/2 top-[21px] h-1 w-full rounded-full transition-all duration-500 ${
                      isCompleted ? 'bg-[#0A5BE0]' : 'bg-black/[6%]'
                    }`} />
                  )}
                  <button
                    type="button"
                    onClick={() => changeStep(s.id, s.id > step ? 'next' : 'prev')}
                    aria-current={isActive ? "step" : undefined}
                    aria-label={`Langkah ${s.id}: ${s.label}${s.optional ? ", opsional" : ""}${isCompleted ? ", selesai" : isActive ? ", sedang dibuka" : ""}`}
                    className={`relative z-10 min-h-11 min-w-11 rounded-full grid place-items-center text-sm font-bold transition-all duration-300 ${
                      isActive 
                        ? 'bg-[#0A5BE0] text-white shadow-lg scale-110' 
                        : isCompleted 
                          ? 'bg-[#0A5BE0]/20 text-[#0A5BE0] border-2 border-[#0A5BE0] hover:bg-[#0A5BE0]/30' 
                          : 'bg-black/[4%] text-muted-foreground border-2 border-black/[8%] hover:border-[#0A5BE0]/40'
                    }`}
                    style={isActive ? { animation: 'pulse-ring 2s infinite' } : {}}
                  >
                    {isCompleted ? <CheckCircle2 className="h-5 w-5" /> : <Icon className="h-4 w-4" />}
                  </button>
                  <span aria-hidden="true" className={`mt-1.5 text-center text-xs leading-tight ${isActive ? 'font-semibold text-[#0A5BE0]' : 'text-muted-foreground'}`}>
                    {s.label}
                    {s.optional && <span className="block font-normal">opsional</span>}
                  </span>
                </li>
              );
            })}
          </ol>

          {/* Step Info */}
          <div className="mb-5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-[#0A5BE0] bg-[#0A5BE0]/10 px-2.5 py-1 rounded-full">
                Langkah {step} dari {steps.length}: {steps[step - 1].label}
              </span>
              {steps[step - 1].optional && (
                <span className="text-xs font-semibold text-amber-800 bg-amber-100 px-2.5 py-1 rounded-full">
                  Opsional, boleh dilewati
                </span>
              )}
              {step === 5 && (
                <span className="text-xs font-semibold text-green-700 bg-green-100 px-2.5 py-1 rounded-full flex items-center gap-1">
                  <Sparkles className="h-3 w-3" /> Selesai
                </span>
              )}
            </div>
            <h2 className="mt-2 text-xl font-bold">{steps[step-1].label}{steps[step-1].optional ? " (opsional)" : ""}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {step === 1 && "Ceritakan tentang dirimu. Agen akan menggunakan ini untuk personalisasi lamaran."}
              {step === 2 && "Tambahkan pengalaman kerja. Setiap entri langsung tersimpan saat kamu menekan Simpan di kartunya. Belum pernah bekerja? Boleh dikosongkan."}
              {step === 3 && "Lengkapi pendidikan, skills, serta penghargaan dan publikasi. Setiap entri langsung tersimpan saat kamu menekan Simpan di kartunya."}
              {step === 4 && "Atur preferensi kerja. Semuanya boleh dikosongkan; pilihan yang kamu isi dipakai agen saat mencari lowongan dan mengisi formulir."}
              {step === 5 && "Periksa profilmu, lalu tekan Simpan & Selesai."}
            </p>
          </div>

          {/* Step Content with Animation */}
          <div 
            key={animKey}
            className="min-h-[300px]"
            style={{
              animation: direction === 'next' 
                ? 'slideInRight 0.35s cubic-bezier(0.4, 0, 0.2, 1)' 
                : 'slideInLeft 0.35s cubic-bezier(0.4, 0, 0.2, 1)',
            }}
          >
            {step === 1 && <Step1Basic formData={formData} setFormData={setFormData} errors={formErrors} />}
            {step === 2 && <ExperienceEditor items={workExps} onSave={saveExperience} onDelete={deleteExperience} onEditingChange={onExpEditing} />}
            {step === 3 && (
              <div className="space-y-6">
                <section aria-labelledby="edu-heading">
                  <h3 id="edu-heading" className="text-sm font-semibold flex items-center gap-2 mb-3">
                    <GraduationCap className="h-4 w-4 text-[#0A5BE0]" /> Pendidikan
                  </h3>
                  <EducationEditor items={educations} onSave={saveEducation} onDelete={deleteEducation} onEditingChange={onEduEditing} />
                </section>
                <section aria-labelledby="skill-heading">
                  <h3 id="skill-heading" className="text-sm font-semibold flex items-center gap-2 mb-3">
                    <Wrench className="h-4 w-4 text-[#0A5BE0]" /> Skills &amp; Keahlian
                  </h3>
                  <SkillsEditor items={userSkills} onSave={saveSkill} onDelete={deleteSkill} onEditingChange={onSkillEditing} />
                </section>
                <section aria-labelledby="ach-heading">
                  <h3 id="ach-heading" className="text-sm font-semibold flex items-center gap-2 mb-3">
                    <Trophy className="h-4 w-4 text-[#0A5BE0]" /> Penghargaan dan Publikasi
                  </h3>
                  <AchievementEditor items={achievements} onSave={saveAchievement} onDelete={deleteAchievement} onEditingChange={onAchEditing} />
                </section>
              </div>
            )}
            {step === 4 && (
              <Step4Preferences
                preferences={preferences}
                setPreferences={setPreferences}
                errors={prefErrors}
                onSalaryError={(key, message) => setPrefErrors((prev) => {
                  const next = { ...prev };
                  if (message) next[key] = message;
                  else delete next[key];
                  return next;
                })}
                state={prefsState}
                loadError={prefsError}
                onRetry={loadPreferences}
              />
            )}
            {step === 5 && (
              <>
                {finished && (
                  <FinishedNextSteps
                    missing={profileGaps({
                      full_name: formData.full_name,
                      current_title: formData.current_title,
                      skills: userSkills.length,
                      experiences: workExps.length,
                      education: educations.length,
                    }).missing}
                    onFix={() => changeStep(1, 'prev')}
                  />
                )}
                <Step5Review formData={formData} workExps={workExps} educations={educations} userSkills={userSkills} preferences={preferences} />
              </>
            )}
          </div>

          {/* Navigation Buttons */}
          <p id="profile-save-hint" className="mt-6 text-xs text-muted-foreground">{saveHintFor(step)}</p>
          <div className="mt-2 flex justify-between items-center pt-4 border-t border-black/[6%]">
            <button 
              type="button"
              onClick={() => changeStep(step - 1, 'prev')} 
              disabled={step === 1}
              className="min-h-11 px-5 rounded-xl border-2 border-black/[8%] bg-black/[4%] text-sm hover:bg-black/[7%] transition disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-2"
            >
              <ChevronLeft className="h-4 w-4" /> Kembali
            </button>
            
            <div className="flex gap-2">
              {step < steps.length && (
                <button 
                  type="button"
                  onClick={() => { void handleSave(); }} 
                  disabled={saving} 
                  aria-describedby="profile-save-hint"
                  className="min-h-11 px-5 rounded-xl border-2 border-[#0A5BE0]/30 bg-[#0A5BE0]/5 text-[#0A5BE0] text-sm font-semibold inline-flex items-center gap-2 hover:bg-[#0A5BE0]/10 transition disabled:opacity-60"
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  Simpan
                </button>
              )}
              
              {step < steps.length ? (
                <button 
                  onClick={() => changeStep(step + 1, 'next')} 
                  className="min-h-11 px-5 rounded-xl bg-[#0A5BE0] text-white text-sm font-semibold inline-flex items-center gap-2 hover:bg-[#0A5BE0]/90 transition shadow-lg shadow-[#0A5BE0]/20 hover:shadow-[#0A5BE0]/30 hover:-translate-y-0.5 active:translate-y-0"
                >
                  Lanjut <ChevronRight className="h-4 w-4" />
                </button>
              ) : (
                <button 
                  type="button"
                  onClick={handleFinish} 
                  disabled={saving}
                  className="min-h-11 px-5 rounded-xl bg-green-700 text-white text-sm font-semibold inline-flex items-center gap-2 hover:bg-green-800 disabled:opacity-60 transition shadow-lg shadow-green-500/20 hover:shadow-green-500/30 hover:-translate-y-0.5 active:translate-y-0"
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Simpan &amp; Selesai
                </button>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT: Live Preview + CV untuk dilampirkan + dokumen tambahan (kartu tampil di semua langkah) */}
        <div className="space-y-6">
        <div className="glass rounded-2xl p-5 md:p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-semibold">Pratinjau CV</h2>
              <p className="text-xs text-muted-foreground">Diperbarui otomatis dari profilmu</p>
            </div>
            <button
              type="button"
              onClick={() => setPreviewOpen((v) => !v)}
              aria-expanded={previewOpen}
              aria-controls="cv-preview-body"
              className="lg:hidden min-h-11 px-3 rounded-full border border-black/[8%] bg-black/[4%] text-xs font-medium text-muted-foreground hover:bg-black/[7%]"
            >
              {previewOpen ? "Sembunyikan pratinjau" : "Lihat pratinjau"}
            </button>
          </div>
          
          <div id="cv-preview-body" className={previewOpen ? "" : "hidden lg:block"}>
          <div className="rounded-xl bg-black/[4%] border-2 border-black/[8%] p-5 text-sm space-y-4 overflow-y-auto max-h-[600px]">
            {/* Header */}
            <div className="pb-4 border-b border-black/[8%]">
              <div className="flex items-center gap-3">
                <div className="h-12 w-12 rounded-full bg-[#0A5BE0] text-white grid place-items-center text-lg font-bold">
                  {displayName.slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <p className="text-base font-bold">{displayName}</p>
                  <p className="text-xs text-muted-foreground">{formData.current_title || "Jabatan belum diisi"}</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
                {formData.location && <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" /> {formData.location}</span>}
                {formData.phone && <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" /> {formData.phone}</span>}
                {formData.email && <span className="inline-flex items-center gap-1"><Mail className="h-3 w-3" /> {formData.email}</span>}
                {formData.linkedin_url && <span className="inline-flex items-center gap-1"><Link2 className="h-3 w-3" /> LinkedIn</span>}
              </div>
            </div>

            {/* Skills */}
            <div>
              <p className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                <Wrench className="h-3 w-3" /> Skill Utama
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {userSkills.length > 0 ? sortSkills(userSkills).map(s => (
                  <span key={s.id ?? s.name} className="text-xs px-2.5 py-1 rounded-full bg-[#0A5BE0] text-white font-medium">{s.name}</span>
                )) : (
                  <span className="text-xs text-muted-foreground">Belum ada skill</span>
                )}
              </div>
            </div>

            {/* Work Experience */}
            <div>
              <p className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                <Briefcase className="h-3 w-3" /> Pengalaman Kerja
              </p>
              <div className="mt-2 space-y-3">
                {workExps.length === 0 && <span className="text-xs text-muted-foreground">Belum ada pengalaman kerja</span>}
                {sortExperiences(workExps).map((exp, i) => (
                  <div key={exp.id ?? i} className={`text-xs transition-all duration-300`}>
                    <p className="font-semibold">{exp.role_title}</p>
                    <p className="text-muted-foreground">{exp.company_name} · {EMPLOYMENT_TYPES.find((t) => t.value === exp.employment_type)?.label ?? exp.employment_type}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {formatMonthYear(exp.start_date)} — {exp.is_current ? "Sekarang" : formatMonthYear(exp.end_date) || "-"}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Education */}
            <div>
              <p className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                <GraduationCap className="h-3 w-3" /> Pendidikan
              </p>
              <div className="mt-2 space-y-2">
                {educations.length === 0 && <span className="text-xs text-muted-foreground">Belum ada riwayat pendidikan</span>}
                {sortEducation(educations).map((edu, i) => (
                  <div key={edu.id ?? i} className="text-xs">
                    <p className="font-semibold">{edu.institution}</p>
                    <p className="text-muted-foreground">{edu.degree} {edu.field_of_study && `· ${edu.field_of_study}`}</p>
                    <p className="text-xs text-muted-foreground">{edu.start_year ?? "-"} — {edu.is_current ? "Sekarang" : edu.end_year ?? "-"} {edu.gpa != null && `· IPK ${edu.gpa}/${edu.max_gpa ?? 4}`}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Certifications */}
            <div>
              <p className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                <Award className="h-3 w-3" /> Sertifikasi
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {certs.length === 0 && <span className="text-xs text-muted-foreground">Belum ada sertifikasi</span>}
                {certs.map((c, i) => (
                  <span key={c.id ?? i} className="text-xs px-2 py-0.5 rounded-md bg-purple-100 text-purple-700 border-2 border-purple-200">
                    {c.name}
                  </span>
                ))}
              </div>
            </div>

            {/* Achievements */}
            <div>
              <p className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                <Trophy className="h-3 w-3" /> Penghargaan dan Publikasi
              </p>
              <div className="mt-2 space-y-2">
                {achievements.length === 0 && <span className="text-xs text-muted-foreground">Belum ada penghargaan atau publikasi</span>}
                {sortAchievements(achievements).map((a, i) => {
                  const { meta, description } = achievementDetails(a);
                  return (
                    <div key={a.id ?? i} className="text-xs">
                      <p className="font-semibold">{a.title}</p>
                      <p className="text-muted-foreground">{meta}</p>
                      {description && <p className="mt-0.5 text-muted-foreground leading-relaxed whitespace-pre-line">{description}</p>}
                    </div>
                  );
                })}
              </div>
            </div>

          </div>
          </div>
        </div>
        {user && <ProfileDocumentsCard userId={user.id} />}
        </div>
      </div>
    </AppShell>
  );
}

// ===== CV UNTUK DILAMPIRKAN: kartu unggah CV (di luar stepper, jadi tampil di semua langkah).
// ===== CV UNTUK DILAMPIRKAN =====

// ResumeBusy : keadaan sibuk kartu CV: kosong, load, upload, view, atau remove (menentukan tombol yang dinonaktifkan).
type ResumeBusy = "" | "load" | "upload" | "view" | "remove";

/**
 * ResumeCard : kartu CV untuk dilampirkan.
 * Props : `userId`, `onUploaded(file, consented)` (dipanggil sesudah CV tersimpan dan pengguna menyetujui pembacaan AI, untuk memicu impor).
 * State : resume (CV tersimpan atau null), busy, error, note, aiConsent (centang persetujuan), loadFailed.
 * Alur: muat CV (`getResume`); pilih berkas -> `uploadResume` (simpan di Storage bucket `resumes` dan path di `profiles.resume_url`) ->
 * bila PDF dan persetujuan dicentang, serahkan ke kartu impor; lihat -> buka lewat signed URL; hapus -> `removeResume`.
 * Efek samping : Storage dan tabel `profiles`, toast.
 */
// Kartu ini hidup di luar stepper, jadi tampil di semua langkah. Berkasnya disimpan di Storage privat `resumes`
// dan path-nya di profiles.resume_url (lihat services/resumeService.ts); agen melampirkannya saat mengisi formulir.
function ResumeCard({ userId, onUploaded }: { userId: string; onUploaded?: (file: File, consented: boolean) => void }) {
  const [resume, setResume] = useState<ResumeRef | null>(null);
  const [busy, setBusy] = useState<ResumeBusy>("load");
  const [error, setError] = useState("");
  // Catatan netral (bukan galat) sesudah unggah: mis. berkas DOC tersimpan tetapi tidak dibaca otomatis.
  const [note, setNote] = useState("");
  const [aiConsent, setAiConsent] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

    // Efek memuat CV saat userId atau reloadKey berubah. `cancelled` mencegah hasil terlambat dipakai bila efek sudah dibersihkan.
  useEffect(() => {
    let cancelled = false;
    setBusy("load");
    setLoadFailed(false);
    getResume(userId)
      .then((found) => { if (!cancelled) setResume(found); })
      .catch((err) => {
        if (cancelled) return;
        setLoadFailed(true);
        setError(err instanceof ResumeError ? err.message : describeError(err, "CV belum bisa dimuat. Coba lagi."));
      })
      .finally(() => { if (!cancelled) setBusy(""); });
    return () => { cancelled = true; };
  }, [userId, reloadKey]);

    // fail : menampilkan pesan galat di kartu dan lewat toast. ResumeError membawa pesan siap pakai; galat lain diterjemahkan.
  const fail = (err: unknown, fallback: string) => {
    const message = err instanceof ResumeError ? err.message : describeError(err, fallback);
    setError(message);
    toast.error(message);
  };

  // Input berkas disembunyikan saat CV sudah ada; fokus dipindah ke judul kartu supaya tidak hilang.
  const focusHeading = () => window.setTimeout(() => heading.current?.focus(), 0);

    // onPick : pengguna memilih berkas. `e.target.value = ""` mengosongkan input agar berkas yang sama bisa dipilih lagi. Berkas
    // diunggah; kegagalan SESUDAH tersimpan (membaca isinya) tidak membatalkan unggahan. Pembacaan AI hanya untuk PDF dan hanya bila
    // persetujuan dicentang; selain itu muncul catatan netral.
  const onPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    setNote("");
    setBusy("upload");
    let saved = false;
    try {
      setResume(await uploadResume(userId, file));
      toast.success("CV tersimpan");
      focusHeading();
      saved = true;
    } catch (err) {
      fail(err, "CV belum terunggah. Coba lagi.");
    } finally {
      setBusy("");
    }
    // CV sudah tersimpan: yang gagal sesudah ini (membaca isinya) tidak membatalkan unggahan. Hanya PDF yang dibaca,
    // dan hanya sekali per unggahan; kartu impor yang memutuskan, menampilkan pratinjau, dan menunggu persetujuan.
    if (saved) {
      const eligible = cvImportEligibility(file);
      if (eligible.eligible && aiConsent) onUploaded?.(file, true);
      else if (eligible.eligible) setNote("CV tersimpan dan tetap bisa dilampirkan. Belum dikirim ke layanan AI. Centang persetujuan lalu unggah ulang jika ingin membuat pratinjau profil otomatis.");
      else setNote(eligible.message);
      setAiConsent(false);
    }
  };

    // onView : membuka CV di tab baru. Tab dibuka saat klik (sebelum await) supaya Safari tidak memblokirnya sebagai popup; alamatnya
    // diisi sesudah signed URL jadi; `opener = null` memutus akses halaman CV ke tab Applify.
  const onView = async () => {
    if (!resume) return;
    setError("");
    setBusy("view");
    // Tab dibuka saat klik, sebelum await, supaya Safari tidak memblokirnya sebagai popup. Alamatnya diisi
    // setelah signed URL jadi; opener diputus supaya halaman CV tidak bisa mengakses tab Applify.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    try {
      const url = await openResume(resume.path);
      if (tab) tab.location.href = url;
      else window.location.assign(url);
    } catch (err) {
      tab?.close();
      fail(err, "CV belum bisa dibuka. Coba lagi.");
    } finally {
      setBusy("");
    }
  };

    // onRemove : menghapus CV dari Storage dan mengosongkan `resume_url`.
  const onRemove = async () => {
    setError("");
    setBusy("remove");
    try {
      await removeResume(userId);
      setResume(null);
      toast.success("CV dihapus");
      focusHeading();
    } catch (err) {
      fail(err, "CV belum terhapus. Coba lagi.");
    } finally {
      setBusy("");
    }
  };

    // Turunan tampilan: working (sedang sibuk), kelas tombol, showPicker (tampilkan pemilih berkas hanya bila belum ada CV dan pemuatan tidak gagal).
  const working = busy !== "";
  const btnBase = "min-h-11 px-4 rounded-lg border-2 text-sm font-medium inline-flex items-center justify-center gap-2 transition disabled:opacity-60 disabled:cursor-not-allowed";
  const actionBtn = `${btnBase} border-black/[8%] bg-black/[4%] hover:bg-black/[7%]`;
  const showPicker = !resume && !loadFailed;
  const spinner = <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />;

    // STRUKTUR TAMPILAN (JSX di bawah): judul kartu, petunjuk format (PDF, DOC, DOCX, maksimal 5 MB), kotak centang persetujuan AI,
    // pemilih berkas atau (bila ada CV) nama berkas dengan tombol Lihat, Ganti, Hapus, serta pesan galat dan catatan.
  return (
    <section id="resume-section" aria-labelledby="resume-heading" className="glass rounded-2xl p-5 md:p-6 ring-2 ring-[#0A5BE0]/30">
      <h2 id="resume-heading" ref={heading} tabIndex={-1} className="font-semibold flex flex-wrap items-center gap-2 focus:outline-none">
        <Paperclip className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" /> CV untuk Dilampirkan
        <span className="rounded-full bg-[#D2F801] px-2 py-0.5 text-xs font-bold text-[#16150F]">Mulai dari sini</span>
      </h2>
      <p id="resume-hint" className="mt-1 text-xs text-muted-foreground">
        Agen melampirkan berkas ini saat mengisi formulir lamaran. PDF, DOC, atau DOCX, maksimal 5 MB.
      </p>
      <p id="resume-import-hint" className="mt-0.5 text-xs text-muted-foreground" data-testid="resume-import-hint">
        {RESUME_IMPORT_HINT}
      </p>
      <div className="mt-3 flex items-start gap-2 text-sm">
        <Checkbox
          id="resume-ai-consent"
          checked={aiConsent}
          onCheckedChange={(checked) => setAiConsent(checked === true)}
          disabled={working}
          aria-describedby="resume-ai-consent-copy"
        />
        <label id="resume-ai-consent-copy" htmlFor="resume-ai-consent" className="cursor-pointer leading-relaxed">
          {AI_CV_CONSENT_TEXT} Persetujuan ini tidak diperlukan untuk menyimpan atau melampirkan berkas.
        </label>
      </div>

      <div className="mt-4" aria-busy={working}>
        <input
          ref={fileInput}
          id="resume-file"
          type="file"
          accept={RESUME_ACCEPT}
          onChange={onPick}
          disabled={working}
          aria-describedby={error ? "resume-hint resume-import-hint resume-error" : "resume-hint resume-import-hint"}
          aria-label={resume ? "Pilih berkas CV pengganti" : undefined}
          className={showPicker ? "peer sr-only" : "hidden"}
        />

        {busy === "load" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            {spinner} Memuat CV...
          </p>
        )}

        {busy !== "load" && showPicker && (
          <label
            htmlFor="resume-file"
            className={`${btnBase} w-full sm:w-auto border-[#0A5BE0]/30 bg-[#0A5BE0]/5 text-[#0A5BE0] hover:bg-[#0A5BE0]/10 peer-focus-visible:ring-2 peer-focus-visible:ring-[#0A5BE0] ${working ? "opacity-60 pointer-events-none" : "cursor-pointer"}`}
          >
            {busy === "upload" ? spinner : <Upload className="h-4 w-4" aria-hidden="true" />}
            {busy === "upload" ? "Mengunggah..." : "Unggah CV"}
          </label>
        )}

        {busy !== "load" && resume && (
          <div className="space-y-3">
            <p className="flex min-w-0 items-center gap-2 text-sm font-medium">
              <FileCheck2 className="h-4 w-4 shrink-0 text-green-700" aria-hidden="true" />
              <span className="truncate" title={resumeFileLabel(resume.path)}>{resumeFileLabel(resume.path)}</span>
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={onView} disabled={working} className={actionBtn}>
                {busy === "view" ? spinner : <Eye className="h-4 w-4" aria-hidden="true" />} Lihat
              </button>
              <button type="button" onClick={() => fileInput.current?.click()} disabled={working} className={actionBtn}>
                {busy === "upload" ? spinner : <RefreshCw className="h-4 w-4" aria-hidden="true" />} Ganti
              </button>
              <button type="button" onClick={onRemove} disabled={working} className={`${actionBtn} text-red-700`}>
                {busy === "remove" ? spinner : <Trash2 className="h-4 w-4" aria-hidden="true" />} Hapus
              </button>
            </div>
          </div>
        )}

        {busy !== "load" && loadFailed && (
          <button type="button" onClick={() => { setError(""); setReloadKey((k) => k + 1); }} className={actionBtn}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" /> Muat ulang
          </button>
        )}
      </div>

      {error && <p id="resume-error" className="mt-3 text-xs text-red-600" role="alert">{error}</p>}
      {note && !error && <p id="resume-note" className="mt-3 text-xs text-muted-foreground" role="status" data-testid="resume-note">{note}</p>}
    </section>
  );
}

// ===== STEP COMPONENTS =====

/**
 * Step1Basic : formulir langkah 1 (profil dasar). Props : `formData`, `setFormData`, `errors` (pesan galat per kolom).
 * Tiap kolom digambar dari daftar `fields` (pendekatan berbasis data: satu loop `map` menggantikan delapan blok input yang
 * hampir sama). Kolom email hanya-baca (email akun login). Kolom angka (tahun pengalaman) diubah ke bilangan bulat.
 */
function Step1Basic({ formData, setFormData, errors }: { 
  formData: any, 
  setFormData: React.Dispatch<React.SetStateAction<any>>,
  errors: Record<string, string>,
}) {
    // fields : definisi kolom (kunci data, label, placeholder, ikon, tipe input) yang dipakai loop `fields.map` di bawah.
  const fields = [
    { key: 'full_name', label: 'Nama Lengkap', placeholder: 'Contoh: Rizky Aditya', icon: User, type: 'text' },
    { key: 'current_title', label: TITLE_FIELD_LABEL, placeholder: TITLE_FIELD_PLACEHOLDER, icon: Briefcase, type: 'text' },
    { key: 'location', label: 'Lokasi', placeholder: 'Contoh: Jakarta, Indonesia', icon: MapPin, type: 'text' },
    { key: 'experience_years', label: 'Tahun Pengalaman', placeholder: '', icon: Calendar, type: 'number' },
    { key: 'phone', label: 'Nomor Telepon', placeholder: '+62 812-3456-7890', icon: Phone, type: 'text' },
    { key: 'email', label: 'Email', placeholder: 'nama@email.com', icon: Mail, type: 'email' },
    { key: 'linkedin_url', label: 'LinkedIn URL', placeholder: 'https://linkedin.com/in/username', icon: Link2, type: 'url' },
    { key: 'portfolio_url', label: 'Portfolio / Website', placeholder: 'https://www.portfolio.com/username', icon: Layers, type: 'url' },
  ];

  return (
    <div className="space-y-4">
      {fields.map((field, i) => {
        const Icon = field.icon;
        return (
          <div 
            key={field.key}
            className="group"
            style={{ animation: `fadeInUp 0.4s ease-out ${i * 0.05}s both` }}
          >
            <label htmlFor={`profile-${field.key}`} className="text-sm font-medium text-foreground flex items-center gap-1.5">
              <Icon className="h-3.5 w-3.5 text-[#0A5BE0]" aria-hidden="true" /> {field.label}{(field.key === 'full_name' || field.key === 'current_title') && <span className="text-red-600" aria-hidden="true"> *</span>}
            </label>
            <input 
              id={`profile-${field.key}`}
              inputMode={field.type === 'number' ? 'numeric' : field.type === 'url' ? 'url' : field.type === 'email' ? 'email' : field.key === 'phone' ? 'tel' : undefined}
              aria-required={field.key === 'full_name' || field.key === 'current_title' ? true : undefined}
              aria-describedby={errors[field.key] ? `profile-${field.key}-error` : field.key === 'email' ? 'profile-email-hint' : field.key === 'portfolio_url' ? 'profile-portfolio-hint' : field.key === 'current_title' ? 'profile-title-hint' : undefined}
              type={field.type}
              value={field.type === 'number' ? (formData[field.key] ?? '') : (formData[field.key] || '')}
              onChange={(e) => {
                const value = field.type === 'number' ? parseInt(e.target.value) || 0 : e.target.value;
                setFormData((prev: any) => ({ ...prev, [field.key]: value }));
              }}
              placeholder={field.placeholder}
              readOnly={field.key === 'email'}
              aria-invalid={!!errors[field.key]}
              className="mt-1.5 w-full h-12 rounded-lg bg-black/[4%] border-2 border-black/[8%] px-4 text-base md:text-sm focus:border-[#0A5BE0]/40 focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/10 transition-all duration-200 hover:border-black/[12%] aria-[invalid=true]:border-red-400 read-only:opacity-70 read-only:cursor-not-allowed"
            />
            {field.key === 'current_title' && <p id="profile-title-hint" className="mt-1 text-xs text-muted-foreground">{TITLE_FIELD_HINT}</p>}
            {field.key === 'email' && <p id="profile-email-hint" className="mt-1 text-xs text-muted-foreground">Email akun login; tidak diubah dari halaman ini.</p>}
            {field.key === 'portfolio_url' && <p id="profile-portfolio-hint" className="mt-1 text-xs text-muted-foreground">Opsional. Diisikan agen bila formulir lowongan menanyakan situs portofolio. Berkas portofolio diunggah di kartu Dokumen tambahan.</p>}
            {errors[field.key] && <p id={`profile-${field.key}-error`} className="mt-1 text-xs text-red-600" role="alert">{errors[field.key]}</p>}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Step4Preferences : formulir langkah 4 (preferensi kerja): gaji yang diharapkan, gaji saat ini, masa pemberitahuan, tipe pekerjaan,
 * tipe kerja (onsite, hybrid, remote), dan lokasi. Props : `preferences`, `setPreferences`, `errors`, `onSalaryError`,
 * `state` ("loading", "ready", "failed"), `loadError`, `onRetry`. Tersimpan lewat ProfilePage.handleSave ke pengaturan agen.
 */
function Step4Preferences({ preferences, setPreferences, errors, onSalaryError, state, loadError, onRetry }: {
  preferences: PreferencesForm,
  setPreferences: React.Dispatch<React.SetStateAction<PreferencesForm>>,
  errors: PreferencesErrors,
  onSalaryError: (key: "desired_salary" | "current_ctc", message: string) => void,
  state: "loading" | "ready" | "failed",
  loadError: string,
  onRetry: () => void,
}) {
    // salaryDrafts : teks yang sedang diketik pengguna untuk dua kolom gaji (mis. "40.000.000"). Disimpan sebagai TEKS terpisah dari angka
    // di `preferences`, karena teks berformat harus diurai (parseIndonesianSalary) dan bisa salah ketik sementara.
  const [salaryDrafts, setSalaryDrafts] = useState({
    desired_salary: numberToText(preferences.desired_salary),
    current_ctc: numberToText(preferences.current_ctc),
  });
    // salaryDirty : penanda kolom gaji mana yang sedang diedit pengguna (ref, tidak memicu gambar ulang), agar sinkronisasi dari luar tidak menimpa ketikan.
  const salaryDirty = useRef({ desired_salary: false, current_ctc: false });
    // Efek: bila nilai angka berubah dari luar (mis. selesai dimuat), perbarui teks kolom, kecuali kolom yang sedang diketik.
  useEffect(() => {
    setSalaryDrafts((current) => ({
      desired_salary: salaryDirty.current.desired_salary ? current.desired_salary : numberToText(preferences.desired_salary),
      current_ctc: salaryDirty.current.current_ctc ? current.current_ctc : numberToText(preferences.current_ctc),
    }));
  }, [preferences.desired_salary, preferences.current_ctc]);
    // Selama preferensi dimuat tampil spinner; bila gagal dimuat tampil ErrorState dan preferensi tidak ikut disimpan.
  if (state === "loading") {
    return (
      <div className="flex items-center justify-center gap-3 py-10 text-muted-foreground" role="status" aria-live="polite">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Memuat preferensimu...
      </div>
    );
  }
  if (state === "failed") {
    return <ErrorState title="Preferensi belum bisa dimuat" message={`${loadError} Preferensi tidak akan ikut disimpan sampai berhasil dimuat, supaya isi lamamu tidak tertimpa kosong.`} onRetry={onRetry} />;
  }

    // numberFields : definisi tiga kolom angka (gaji diharapkan, gaji saat ini, masa pemberitahuan).
  const numberFields: Array<{ key: "desired_salary" | "current_ctc" | "notice_period"; label: string; hint: string; icon: any; prefix: string; step: number }> = [
    { key: 'desired_salary', label: 'Gaji yang diharapkan', hint: 'Dalam rupiah. Angka ini dipakai apa adanya saat agen mengisi kolom gaji di formulir, jadi tulis sesuai yang biasa diminta (misalnya per bulan).', icon: DollarSign, prefix: 'Rp ', step: 500000 },
    { key: 'current_ctc', label: 'Gaji saat ini', hint: 'Boleh dikosongkan. Dipakai bila formulir menanyakannya.', icon: DollarSign, prefix: 'Rp ', step: 500000 },
    { key: 'notice_period', label: 'Masa pemberitahuan (hari)', hint: 'Berapa hari kamu perlu memberi tahu tempat kerja sekarang sebelum pindah. Isi 0 bila bisa langsung.', icon: Clock, prefix: '', step: 1 },
  ];
    // chip : kelas gaya tombol pilihan (aktif biru, tidak aktif abu).
  const chip = (active: boolean) =>
    `min-h-11 px-4 rounded-lg text-sm font-medium border-2 transition-all duration-200 ${
      active ? 'border-[#0A5BE0] bg-[#0A5BE0] text-white shadow-md' : 'border-black/[8%] bg-black/[4%] text-muted-foreground hover:border-black/[16%]'
    }`;

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground bg-black/[3%] border-2 border-black/[6%] rounded-lg p-3 leading-relaxed">
        Preferensi ini disimpan di Pengaturan Agen, jadi perubahan di sini dan di sana saling terlihat.
      </p>
      <div className="space-y-4">
        {numberFields.map((field, i) => {
          const Icon = field.icon;
          const id = `pref-${field.key}`;
          return (
            <div key={field.key} style={{ animation: `fadeInUp 0.4s ease-out ${i * 0.08}s both` }}>
              <label htmlFor={id} className="text-sm font-medium text-foreground flex items-center gap-1.5">
                <Icon className="h-3.5 w-3.5 text-[#0A5BE0]" aria-hidden="true" /> {field.label}
              </label>
              <div className="mt-1.5 relative">
                {field.prefix && (
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-sm text-muted-foreground" aria-hidden="true">{field.prefix}</span>
                )}
                {field.key === "desired_salary" || field.key === "current_ctc" ? (
                  <input
                    id={id}
                    type="text"
                    inputMode="decimal"
                    value={salaryDrafts[field.key]}
                    placeholder="Contoh: 5.000.000 atau 6,5 jt"
                    onChange={(e) => {
                      const raw = e.target.value;
                      const key = field.key as "desired_salary" | "current_ctc";
                      const parsed = raw.trim() ? parseIndonesianSalary(raw) : 0;
                      salaryDirty.current[key] = true;
                      setSalaryDrafts((current) => ({ ...current, [key]: raw }));
                      if (raw.trim() && parsed === null) onSalaryError(key, "Format gaji belum dikenali. Contoh: 5.000.000 atau 6,5 jt.");
                      else {
                        onSalaryError(key, "");
                        setPreferences((current) => ({ ...current, [key]: parsed ?? 0 }));
                      }
                    }}
                    onBlur={() => {
                      const key = field.key as "desired_salary" | "current_ctc";
                      const raw = salaryDrafts[key];
                      const parsed = raw.trim() ? parseIndonesianSalary(raw) : 0;
                      if (raw.trim() && parsed === null) return;
                      const value = parsed ?? 0;
                      salaryDirty.current[key] = false;
                      setSalaryDrafts((current) => ({ ...current, [key]: value ? String(value) : "" }));
                      setPreferences((current) => ({ ...current, [key]: value }));
                      onSalaryError(key, "");
                    }}
                    aria-invalid={!!errors[field.key]}
                    aria-describedby={`${id}-hint`}
                    className={`w-full h-12 rounded-lg bg-black/[4%] border-2 border-black/[8%] text-base md:text-sm focus:border-[#0A5BE0]/40 focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/10 transition-all aria-[invalid=true]:border-red-400 ${field.prefix ? 'pl-10' : 'pl-4'} pr-4`}
                  />
                ) : (
                  <input
                    id={id}
                    type="number"
                    inputMode="numeric"
                    // STATUS UAT-051: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-03 oleh Claude (Dealls PT Artra Intra Teknologi, persetujuan cac42502 terkirim, bukti vault 51) | BEKU: jangan ubah
                    // Kolom ini hanya masa pemberitahuan: kosong = null (belum diisi), 0 tetap 0 (bisa langsung) dan tampil "0".
                    value={preferences.notice_period ?? ''}
                    placeholder="Kosongkan bila tidak ingin diisi"
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      setPreferences({ ...preferences, notice_period: raw === '' ? null : Math.max(0, parseInt(raw, 10) || 0) });
                    }}
                    min={0}
                    step={field.step}
                    aria-invalid={!!errors[field.key]}
                    aria-describedby={`${id}-hint`}
                    className={`w-full h-12 rounded-lg bg-black/[4%] border-2 border-black/[8%] text-base md:text-sm focus:border-[#0A5BE0]/40 focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/10 transition-all aria-[invalid=true]:border-red-400 ${field.prefix ? 'pl-10' : 'pl-4'} pr-4`}
                  />
                )}
              </div>
              <p id={`${id}-hint`} className="mt-1 text-xs text-muted-foreground">{field.hint}</p>
              {errors[field.key] && <p className="mt-1 text-xs text-red-600" role="alert">{errors[field.key]}</p>}
            </div>
          );
        })}
      </div>

      {/* "Tipe pekerjaan" tidak ditampilkan: nilainya tersimpan (job_type_filter) tetapi belum ada pencarian yang menyaringnya. */}

      {/* Model kerja: menyaring hasil pencarian, jadi tidak ada pilihan bawaan */}
      <fieldset style={{ animation: `fadeInUp 0.4s ease-out 0.32s both` }}>
        <legend className="text-sm font-medium text-foreground flex items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5 text-[#0A5BE0]" aria-hidden="true" /> Model kerja
        </legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {WORK_TYPE_OPTIONS.map((o) => {
            const active = preferences.work_types.includes(o.value);
            return (
              <button key={o.value} type="button" aria-pressed={active}
                onClick={() => setPreferences({ ...preferences, work_types: toggleInList(preferences.work_types, o.value) })}
                className={chip(active)}>{o.label}</button>
            );
          })}
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground">Bila ada yang dipilih, hasil pencarian agen hanya menampilkan lowongan dengan model kerja itu. Tanpa pilihan, semua model kerja ditampilkan.</p>
      </fieldset>

      {/* Lokasi */}
      <div style={{ animation: `fadeInUp 0.4s ease-out 0.4s both` }}>
        <label htmlFor="pref-search_location" className="text-sm font-medium text-foreground flex items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5 text-[#0A5BE0]" aria-hidden="true" /> Lokasi pencarian
        </label>
        <input
          id="pref-search_location"
          value={preferences.search_location}
          onChange={(e) => setPreferences({ ...preferences, search_location: e.target.value })}
          placeholder="Contoh: Yogyakarta, Jakarta, atau Remote"
          aria-invalid={!!errors.search_location}
          className="mt-1.5 w-full h-12 rounded-lg bg-black/[4%] border-2 border-black/[8%] px-4 text-base md:text-sm focus:border-[#0A5BE0]/40 focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/10 transition-all aria-[invalid=true]:border-red-400"
        />
        {errors.search_location && <p className="mt-1 text-xs text-red-600" role="alert">{errors.search_location}</p>}
      </div>
    </div>
  );
}

// (FinishedNextSteps di bawah): kotak status sesudah "Simpan dan Selesai". Bila profil masih kurang sesuatu tampil kuning dengan daftar
// kekurangan dan tombol kembali memperbaiki; bila lengkap tampil hijau dengan tautan ke /jobs dan /dashboard.
/**
 * Muncul setelah "Simpan & Selesai" berhasil. Hijau dengan langkah lanjut hanya bila profil lengkap; bila langkah
 * Tinjau menemukan yang kurang (misalnya jabatan), kotaknya kuning dan menyebut yang kurang.
 */
function FinishedNextSteps({ missing, onFix }: { missing: string[]; onFix: () => void }) {
  if (finishedKind({ missing }) === "incomplete") {
    return (
      <section aria-labelledby="finished-heading" role="status" data-testid="profile-finished-incomplete" className="mb-5 rounded-xl border-2 border-amber-300 bg-amber-50 p-4">
        <h3 id="finished-heading" className="flex items-center gap-2 text-base font-bold text-amber-900">
          <AlertCircle className="h-5 w-5" aria-hidden="true" /> {FINISHED_INCOMPLETE_HEADING}
        </h3>
        <p className="mt-1 text-sm text-amber-900">{FINISHED_INCOMPLETE_LEAD}</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-amber-900">
          {missing.map((m) => <li key={m}>{m}</li>)}
        </ul>
        <button
          type="button"
          onClick={onFix}
          className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0A5BE0] px-5 text-sm font-semibold text-white hover:bg-[#0256d3] transition"
        >
          {FINISHED_INCOMPLETE_ACTION} <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </section>
    );
  }
  return (
    <section aria-labelledby="finished-heading" role="status" data-testid="profile-finished-complete" className="mb-5 rounded-xl border-2 border-green-300 bg-green-50 p-4">
      <h3 id="finished-heading" className="flex items-center gap-2 text-base font-bold text-green-900">
        <CheckCircle2 className="h-5 w-5" aria-hidden="true" /> {FINISHED_COMPLETE_HEADING}
      </h3>
      <p className="mt-1 text-sm text-green-900">Langkah berikutnya: cari lowongan yang cocok, lalu minta AI menyiapkan draf lamarannya.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link to="/jobs" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0A5BE0] px-5 text-sm font-semibold text-white hover:bg-[#0256d3] transition">
          Cari lowongan <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Link>
        <Link to="/dashboard" className="inline-flex min-h-11 items-center rounded-xl border-2 border-green-700/30 px-5 text-sm font-semibold text-green-900 hover:bg-green-100 transition">
          Ke Beranda
        </Link>
      </div>
    </section>
  );
}

// Step5Review (di bawah): ringkasan hanya-baca profil dasar, pengalaman, pendidikan, skill, dan preferensi untuk diperiksa sebelum Simpan dan Selesai.
function Step5Review({ formData, workExps, educations, userSkills, preferences }: any) {
  return (
    <div className="space-y-5">
      {/* Profile Summary */}
      <div 
        className="rounded-xl bg-[#0A5BE0]/5 border-2 border-[#0A5BE0]/20 p-4"
        style={{ animation: `fadeInUp 0.4s ease-out 0s both` }}
      >
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-full bg-[#0A5BE0] text-white grid place-items-center text-sm font-bold">
            {formData.full_name?.slice(0, 2)?.toUpperCase() || 'U'}
          </div>
          <div>
            <p className="text-sm font-bold">{formData.full_name || "Nama belum diisi"}</p>
            <p className="text-xs text-muted-foreground">{formData.current_title || "Jabatan belum diisi"} · {formData.experience_years} tahun pengalaman</p>
          </div>
        </div>
      </div>

      {/* Quick Stats */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: 'Pengalaman', value: workExps.length, icon: Briefcase, color: 'text-teal-600', bg: 'bg-teal-50' },
          { label: 'Pendidikan', value: educations.length, icon: GraduationCap, color: 'text-amber-600', bg: 'bg-amber-50' },
          { label: 'Skills', value: userSkills.length, icon: Wrench, color: 'text-[#0A5BE0]', bg: 'bg-blue-50' },
        ].map((stat, i) => {
          const Icon = stat.icon;
          return (
            <div 
              key={stat.label}
              className={`rounded-xl ${stat.bg} border-2 border-black/[6%] p-3 text-center transition-all duration-300 hover:scale-105 hover:shadow-sm`}
              style={{ animation: `fadeInUp 0.4s ease-out ${0.1 + i * 0.1}s both` }}
            >
              <Icon className={`h-5 w-5 mx-auto ${stat.color} mb-1`} />
              <p className="text-lg font-bold tabular-nums">{stat.value}</p>
              <p className="text-xs text-muted-foreground">{stat.label}</p>
            </div>
          );
        })}
      </div>

      {/* Preferences Summary */}
      <div 
        className="rounded-xl border-2 border-black/[8%] bg-black/[2%] p-4 space-y-2"
        style={{ animation: `fadeInUp 0.4s ease-out 0.4s both` }}
      >
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <Target className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" /> Preferensi
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
          <div className="flex items-center gap-2">
            <DollarSign className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <span className="text-muted-foreground">Gaji harapan:</span>
            <span className="font-medium">{preferences.desired_salary > 0 ? `Rp ${preferences.desired_salary.toLocaleString("id-ID")}` : "-"}</span>
          </div>
          <div className="flex items-center gap-2">
            <MapPin className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <span className="text-muted-foreground">Model:</span>
            <span className="font-medium">{preferences.work_types.length ? preferences.work_types.map((v: string) => WORK_TYPE_OPTIONS.find((o) => o.value === v)?.label ?? v).join(", ") : "Semua"}</span>
          </div>
          <div className="flex items-center gap-2">
            <Clock className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <span className="text-muted-foreground">Pemberitahuan:</span>
            <span className="font-medium">{preferences.notice_period === null ? "-" : preferences.notice_period === 0 ? "Bisa langsung" : `${preferences.notice_period} hari`}</span>
          </div>
        </div>
      </div>

      {/* Completion Message: ready only when the data the draft prompt always uses is present */}
      {(() => {
        const gaps = profileGaps({
          full_name: formData.full_name,
          current_title: formData.current_title,
          skills: userSkills.length,
          experiences: workExps.length,
          education: educations.length,
        });
        const ready = gaps.missing.length === 0;
        return (
          <div
            className={`rounded-xl border-2 p-4 ${ready ? "bg-green-50 border-green-200 text-center" : "bg-amber-50 border-amber-200"}`}
            style={{ animation: `fadeInUp 0.5s ease-out 0.6s both` }}
          >
            {ready && (
              <div className="h-12 w-12 rounded-full bg-green-100 text-green-600 grid place-items-center mx-auto mb-2">
                <CheckCircle2 className="h-6 w-6" />
              </div>
            )}
            <p className={`text-sm font-semibold ${ready ? "text-green-800" : "text-amber-800"}`}>{ready ? "Profil siap dipakai" : "Lengkapi dulu"}</p>
            {gaps.missing.length > 0 && (
              <ul className="mt-1 space-y-0.5 text-xs text-amber-800 list-disc pl-4">
                {gaps.missing.map((m) => <li key={m}>{m}</li>)}
              </ul>
            )}
            {gaps.tips.length > 0 && (
              <ul className={`mt-2 space-y-0.5 text-xs list-disc pl-4 ${ready ? "text-green-700 text-left" : "text-muted-foreground"}`}>
                {gaps.tips.map((t) => <li key={t}>{t}</li>)}
              </ul>
            )}
            <p className={`text-xs mt-2 ${ready ? "text-green-700" : "text-muted-foreground"}`}>
              Draf lamaran memakai nama, jabatan, lama pengalaman, skill, dan tiga pengalaman kerja terbaru dari profil ini.
            </p>
          </div>
        );
      })()}
    </div>
  );
}

export default ProfilePage;

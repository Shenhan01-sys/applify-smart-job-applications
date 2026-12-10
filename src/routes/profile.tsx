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
  // mockProfile: data profil contoh (mode demo).
  mockProfile as mockProfileData,
  // mockWorkExperiences: riwayat kerja contoh.
  mockWorkExperiences,
  // mockEducation: pendidikan contoh.
  mockEducation,
  // mockCertifications: sertifikasi contoh.
  mockCertifications,
  // mockAchievements: penghargaan contoh.
  mockAchievements,
  // mockUserSkills: skill contoh.
  mockUserSkills,
// Data contoh untuk mode demo, dari src/mocks/mockData.
} from "@/mocks/mockData";
// profileService = akses data profil: getFullProfile dan operasi tambah, ubah, hapus tiap bagian.
import { profileService } from "@/services/profileService";
// automationApi = pembungkus panggilan HTTP ke backend Fastify (di sini untuk membaca dan menyimpan pengaturan agen).
import { automationApi } from "@/services/automationApi";
// Layar galat dengan tombol Coba lagi.
import { ErrorState } from "@/components/ErrorState";
// describeError / describeApiError = mengubah galat menjadi pesan Indonesia yang ramah pengguna.
// Pengubah galat Supabase atau auth menjadi kalimat Indonesia.
import { describeError } from "@/lib/authErrors";
// Pengubah galat dari backend menjadi kalimat Indonesia.
import { describeApiError } from "@/lib/apiErrors";
// Aturan unggah CV: tipe berkas yang diterima, label berkas, dan tipe referensi CV.
import { RESUME_ACCEPT, resumeFileLabel, type ResumeRef } from "@/lib/resumeUpload";
// resumeService = unggah, baca, buka (signed URL), dan hapus CV; ResumeError = galat khusus unggahan.
import { getResume, uploadResume, removeResume, openResume, ResumeError } from "@/services/resumeService";
// WELCOME_STEPS = daftar langkah di banner sambutan.
import { WELCOME_STEPS } from "@/lib/onboarding";
// Aturan banner sambutan dan pengingat: teks, kunci localStorage, pembaca dan penulis penanda, serta penentu mode banner.
import {
  // REMINDER_CLOSE_LABEL: tulisan tombol tutup pengingat.
  REMINDER_CLOSE_LABEL,
  // REMINDER_DISMISSED_KEY: kunci localStorage penanda pengingat sudah ditutup.
  REMINDER_DISMISSED_KEY,
  // REMINDER_HEADING: judul pengingat.
  REMINDER_HEADING,
  // REMINDER_LEAD: kalimat pembuka pengingat.
  REMINDER_LEAD,
  // WELCOME_CLOSE_LABEL: tulisan tombol tutup banner sambutan.
  WELCOME_CLOSE_LABEL,
  // WELCOME_CV_LINE: kalimat ajakan unggah CV.
  WELCOME_CV_LINE,
  // WELCOME_HEADING: judul banner sambutan.
  WELCOME_HEADING,
  // WELCOME_LEAD: kalimat pembuka sambutan.
  WELCOME_LEAD,
  // WELCOME_NO_SEND_LINE: kalimat bahwa tidak ada lamaran terkirim tanpa persetujuan.
  WELCOME_NO_SEND_LINE,
  // WELCOME_SEEN_KEY: kunci localStorage penanda sambutan sudah dilihat.
  WELCOME_SEEN_KEY,
  // browserStore: akses localStorage browser yang aman.
  browserStore,
  // readFlag: membaca penanda dari penyimpanan.
  readFlag,
  // welcomeMode: memutuskan banner penuh, pengingat, atau tidak ada.
  welcomeMode,
  // writeFlag: menulis penanda ke penyimpanan.
  writeFlag,
// Fungsi dan teks sambutan pengguna baru, dari src/lib/profileWelcome.
} from "@/lib/profileWelcome";
// Aturan murni preferensi kerja: nilai awal, pilihan tipe kerja, konversi dari dan ke format pengaturan, validasi, tombol pilihan ganda.
import {
  // EMPTY_PREFERENCES: nilai awal preferensi kosong.
  EMPTY_PREFERENCES,
  // WORK_TYPE_OPTIONS: pilihan tipe kerja (remote, hybrid, di kantor).
  WORK_TYPE_OPTIONS,
  // preferencesFromSettings: mengubah pengaturan agen dari backend menjadi isian formulir.
  preferencesFromSettings,
  // preferencesToSettings: mengubah isian formulir menjadi format pengaturan untuk backend.
  preferencesToSettings,
  // toggleInList: menambah atau membuang satu nilai dari daftar.
  toggleInList,
  // validatePreferences: memeriksa isian preferensi dan mengembalikan galatnya.
  validatePreferences,
  // type PreferencesErrors: bentuk daftar galat preferensi (hanya tipe).
  type PreferencesErrors,
  // type PreferencesForm: bentuk isian preferensi (hanya tipe).
  type PreferencesForm,
// Bentuk dan fungsi preferensi kerja, dari src/lib/profilePreferences.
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
  // achievementDetails: menyusun keterangan dan deskripsi satu penghargaan untuk pratinjau.
  achievementDetails,
  // buildProfileRow: membentuk baris tabel profiles dari isian dan memeriksanya.
  buildProfileRow,
  // formatMonthYear: memformat tanggal menjadi bulan dan tahun.
  formatMonthYear,
  // profileGaps: memeriksa apa yang masih kurang agar profil layak untuk draf AI.
  profileGaps,
  // saveHintFor: teks petunjuk tombol Simpan untuk langkah tertentu.
  saveHintFor,
  // TITLE_FIELD_HINT: petunjuk kolom jabatan.
  TITLE_FIELD_HINT,
  // TITLE_FIELD_LABEL: label kolom jabatan.
  TITLE_FIELD_LABEL,
  // TITLE_FIELD_PLACEHOLDER: contoh isian kolom jabatan.
  TITLE_FIELD_PLACEHOLDER,
  // FINISHED_INCOMPLETE_ACTION: tulisan tombol saat profil belum lengkap.
  FINISHED_INCOMPLETE_ACTION,
  // FINISHED_INCOMPLETE_HEADING: judul saat profil belum lengkap.
  FINISHED_INCOMPLETE_HEADING,
  // FINISHED_INCOMPLETE_LEAD: kalimat saat profil belum lengkap.
  FINISHED_INCOMPLETE_LEAD,
  // FINISHED_COMPLETE_HEADING: judul saat profil sudah lengkap.
  FINISHED_COMPLETE_HEADING,
  // finishedKind: memutuskan tampilan lengkap atau belum lengkap.
  finishedKind,
  // sortAchievements: mengurutkan penghargaan.
  sortAchievements,
  // sortExperiences: mengurutkan pengalaman.
  sortExperiences,
  // sortEducation: mengurutkan pendidikan.
  sortEducation,
  // sortSkills: mengurutkan skill.
  sortSkills,
  // EMPLOYMENT_TYPES: pilihan tipe pekerjaan.
  EMPLOYMENT_TYPES,
  // type AchievementRow: bentuk baris penghargaan (hanya tipe).
  type AchievementRow,
  // type EducationRow: bentuk baris pendidikan (hanya tipe).
  type EducationRow,
  // type ExperienceRow: bentuk baris pengalaman (hanya tipe).
  type ExperienceRow,
  // type SkillRow: bentuk baris skill (hanya tipe).
  type SkillRow,
// Bentuk data dan validasi formulir profil, dari src/lib/profileForms.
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
// Mendaftarkan rute /profile (pembuat rute lalu objek opsi).
export const Route = createFileRoute("/profile")({
  // beforeLoad = penjaga login sebelum halaman digambar.
  beforeLoad: async ({ location }) => {
    // Mode demo tidak butuh login.
    if (isMockMode()) return;
    // Baca sesi login dari klien Supabase.
    const { data: { session } } = await supabase.auth.getSession();
    // Tanpa sesi: lempar redirect ke /login membawa alamat asal.
    if (!session) throw redirect({ to: "/login", search: loginSearchWithRedirect(location) });
  },
  // head: judul tab browser.
  head: () => ({ meta: [{ title: "Profil — Applify" }] }),
  // `?welcome=1` dikirim setelah daftar atau masuk pertama saat profil masih kosong (lihat lib/onboarding.ts).
  validateSearch: (search: Record<string, unknown>): { welcome?: 1 } =>
    // Hanya ?welcome=1 yang diakui; nilai lain dibuang. Setara validasi query string di Laravel: $request->validate(['welcome' => 'sometimes|in:1']).
    search.welcome === 1 || search.welcome === "1" || search.welcome === true ? { welcome: 1 } : {},
  // component: fungsi penggambar halaman (ProfilePage).
  component: ProfilePage,
});

// steps : lima langkah stepper. `optional: true` berarti langkah boleh dilewati (hanya Preferensi).
const steps = [
  // Langkah 1: Profil Dasar, wajib.
  { id: 1, label: "Profil Dasar", icon: User, optional: false },
  // Langkah 2: Pengalaman, wajib.
  { id: 2, label: "Pengalaman", icon: Briefcase, optional: false },
  // Langkah 3: Pendidikan (bersama skill dan penghargaan), wajib.
  { id: 3, label: "Pendidikan", icon: GraduationCap, optional: false },
  // Langkah 4: Preferensi, boleh dilewati.
  { id: 4, label: "Preferensi", icon: Target, optional: true },
  // Langkah 5: Periksa, wajib.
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
  // welcome: nilai ?welcome=1 dari alamat (bila ada).
  const { welcome } = Route.useSearch();
    // BANNER SAMBUTAN: state di bawah ini mengingat apakah banner sudah dilihat atau ditutup. `useState(() => ...)` = nilai awal
    // dihitung sekali (bentuk fungsi), di sini membaca localStorage.
  // Banner penuh hanya sekali: status "sudah dilihat" disimpan di localStorage dan ditulis begitu banner tampil.
  const [welcomeSeenAtMount] = useState(() => readFlag(browserStore(), WELCOME_SEEN_KEY));
  // welcomeOpen: apakah banner sambutan penuh sedang terbuka.
  const [welcomeOpen, setWelcomeOpen] = useState(true);
  // reminderClosed: apakah pengingat sudah ditutup (dibaca dari localStorage sekali).
  const [reminderClosed, setReminderClosed] = useState(() => readFlag(browserStore(), REMINDER_DISMISSED_KEY));
  // Pratinjau CV dilipat di ponsel (satu kolom); di layar lebar selalu terbuka.
  const [previewOpen, setPreviewOpen] = useState(false);
  // Kartu impor dipicu juga oleh unggahan CV (PDF) di kartu CV untuk Dilampirkan: satu unggahan, satu impor.
  const importRef = useRef<LinkedInImportHandle>(null);
  // step: langkah stepper yang aktif (1 sampai 5).
  const [step, setStep] = useState(1);
  // direction: arah animasi geser antar langkah.
  const [direction, setDirection] = useState<'next' | 'prev'>('next');
  // animKey: naik tiap pindah langkah supaya animasi diputar ulang.
  const [animKey, setAnimKey] = useState(0);
  // loading: true selama profil dimuat.
  const [loading, setLoading] = useState(true);
  // saving: true selama proses simpan.
  const [saving, setSaving] = useState(false);
  // true setelah "Simpan & Selesai" berhasil: menampilkan langkah lanjut (cari lowongan)
  const [finished, setFinished] = useState(false);
  
    // formData : isian profil dasar (Step1Basic). Semua string kecuali experience_years (angka).
  // Form states
  const [formData, setFormData] = useState({
    // full_name: nama lengkap.
    full_name: "",
    // current_title: jabatan sekarang.
    current_title: "",
    // location: lokasi.
    location: "",
    // experience_years: lama pengalaman (angka).
    experience_years: 0,
    // phone: nomor telepon.
    phone: "",
    // email: email (diisi dari akun login).
    email: "",
    // linkedin_url: tautan LinkedIn.
    linkedin_url: "",
    // portfolio_url: tautan portofolio.
    portfolio_url: "",
  });
  // formErrors: galat per kolom profil dasar.
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  // loadError: pesan galat pemuatan profil.
  const [loadError, setLoadError] = useState("");
  // reloadKey: naik saat tombol Coba lagi ditekan untuk memuat ulang.
  const [reloadKey, setReloadKey] = useState(0);

    // Daftar tiap bagian profil. Nilai awal fungsi `() => (isMockMode() ? [...contoh] : [])` : contoh hanya di mode demo.
  // Real accounts start empty and fill these from the database; the sample rows are demo mode only.
  const [workExps, setWorkExps] = useState<any[]>(() => (isMockMode() ? [...mockWorkExperiences] : []));
  // educations: daftar pendidikan.
  const [educations, setEducations] = useState<any[]>(() => (isMockMode() ? [...mockEducation] : []));
  // certs: daftar sertifikasi.
  const [certs, setCerts] = useState<any[]>(() => (isMockMode() ? [...mockCertifications] : []));
  // Penghargaan dan publikasi (tabel achievements): diedit di langkah 3, dipakai juga untuk mendeteksi duplikat saat impor PDF LinkedIn.
  const [achievements, setAchievements] = useState<any[]>(() => (isMockMode() ? [...mockAchievements] : []));
  // userSkills: daftar skill pengguna.
  const [userSkills, setUserSkills] = useState<any[]>(() => (isMockMode() ? [...mockUserSkills] : []));
  // Preferensi langkah 4 disimpan ke user_automation_settings (lewat server otomasi). 'failed' = belum bisa
  // dimuat, dan dalam keadaan itu preferensi tidak ikut disimpan supaya tidak menimpa nilai lama dengan kosong.
  const [preferences, setPreferences] = useState<PreferencesForm>(() =>
    // Mode demo: preferensi contoh.
    isMockMode()
      // Nilai preferensi contoh untuk mode demo: gaji harapan, gaji sekarang, masa tunggu, jenis kerja, dan lokasi.
      ? { desired_salary: 40000000, current_ctc: 30000000, notice_period: 30, job_types: ["full-time"], work_types: ["hybrid"], search_location: "Jakarta" }
      // Akun nyata mulai dari preferensi kosong.
      : EMPTY_PREFERENCES,
  );
  // prefsState: keadaan pemuatan preferensi (loading, ready, failed).
  const [prefsState, setPrefsState] = useState<"loading" | "ready" | "failed">(isMockMode() ? "ready" : "loading");
  // prefsError: pesan galat pemuatan preferensi.
  const [prefsError, setPrefsError] = useState("");
  // prefErrors: galat per kolom preferensi.
  const [prefErrors, setPrefErrors] = useState<PreferencesErrors>({});
  // savedFormJson: salinan teks JSON isian terakhir yang tersimpan (pembanding perubahan).
  const [savedFormJson, setSavedFormJson] = useState<string | null>(null);
  // savedPrefsJson: salinan teks JSON preferensi terakhir yang tersimpan.
  const [savedPrefsJson, setSavedPrefsJson] = useState<string | null>(null);
    // Pelacakan editor yang sedang terbuka (kunci "exp", "edu", "skill", "ach"). `setEditorOpen` tidak membuat objek baru bila nilainya
    // sama (mencegah gambar ulang berlebih). hasOpenEditor true bila ada editor terbuka; dipakai menahan pindah langkah dan mengaktifkan peringatan tutup tab.
  const [openEditors, setOpenEditors] = useState<Record<string, boolean>>({});
  // setEditorOpen: mencatat editor mana yang terbuka (kunci exp, edu, skill, ach).
  const setEditorOpen = useCallback((key: string, open: boolean) => {
    // Ubah hanya bila nilainya berbeda, supaya tidak menggambar ulang tanpa perlu.
    setOpenEditors((prev) => (prev[key] === open ? prev : { ...prev, [key]: open }));
  // Dependensi [] pada useCallback: fungsi ini dibuat sekali.
  }, []);
  // Penangan untuk editor pengalaman.
  const onExpEditing = useCallback((open: boolean) => setEditorOpen("exp", open), [setEditorOpen]);
  // Penangan untuk editor pendidikan.
  const onEduEditing = useCallback((open: boolean) => setEditorOpen("edu", open), [setEditorOpen]);
  // Penangan untuk editor skill.
  const onSkillEditing = useCallback((open: boolean) => setEditorOpen("skill", open), [setEditorOpen]);
  // Penangan untuk editor penghargaan.
  const onAchEditing = useCallback((open: boolean) => setEditorOpen("ach", open), [setEditorOpen]);
  // hasOpenEditor: true bila ada satu editor atau lebih yang terbuka.
  const hasOpenEditor = Object.values(openEditors).some(Boolean);

    // loadPreferences : membaca preferensi kerja dari backend (pengaturan agen) lalu mengubahnya ke bentuk formulir. Status "loading",
    // "ready", atau "failed" menentukan tampilan Step4Preferences dan apakah preferensi boleh disimpan.
  const loadPreferences = useCallback(async () => {
    // Mode demo: preferensi sudah ada.
    if (isMockMode()) return;
    // Nyalakan status memuat.
    setPrefsState("loading");
    // Hapus pesan galat lama.
    setPrefsError("");
    // try: galat backend ditangkap di catch di bawah.
    try {
      // Baca pengaturan agen dari backend.
      const settings = await automationApi.getSettings();
      // Ubah ke bentuk isian formulir.
      const loaded = preferencesFromSettings(settings as Record<string, unknown>);
      // Simpan ke state.
      setPreferences(loaded);
      // Simpan salinan JSON sebagai pembanding perubahan.
      setSavedPrefsJson(JSON.stringify(loaded));
      // Tandai siap.
      setPrefsState("ready");
    // Galat memuat preferensi ditangkap di sini.
    } catch (err) {
      // Simpan pesan galat ramah pengguna.
      setPrefsError(describeApiError(err, "Preferensi kerjamu belum bisa dimuat."));
      // Tandai gagal.
      setPrefsState("failed");
    }
  // Dependensi [] : fungsi tidak pernah dibuat ulang, aman dipakai sebagai dependensi useEffect.
  }, []);

    // Efek pemuatan profil: jalan saat `user` atau `reloadKey` berubah (tombol Coba lagi menaikkan reloadKey). Fungsi dalam
    // `loadProfile` async karena efek tidak boleh async langsung. Mode demo memakai data contoh. `finally` selalu mematikan layar Memuat.
  useEffect(() => {
    // loadProfile: fungsi async (callback efek tidak boleh async).
    async function loadProfile() {
      // Mode demo: isi dari data contoh.
      if (isMockMode()) {
        // data: profil contoh.
        const data = mockProfileData;
        // loaded: isian dengan nilai cadangan string kosong.
        const loaded = {
          // Tiap `|| ""` mengganti nilai kosong dengan teks kosong, karena kotak input tidak menerima null. Setara PHP: $data->full_name ?? ''.
          full_name: data.full_name || "",
          // jabatan sekarang
          current_title: data.current_title || "",
          // lokasi
          location: data.location || "",
          // lama pengalaman (angka)
          experience_years: data.experience_years || 0,
          // nomor telepon
          phone: data.phone || "",
          // email contoh
          email: "demo@applify.id",
          // tautan LinkedIn
          linkedin_url: data.linkedin_url || "",
          // tautan portofolio
          portfolio_url: data.portfolio_url || "",
        };
        // Simpan isian.
        setFormData(loaded);
        // Simpan salinan JSON pembanding.
        setSavedFormJson(JSON.stringify(loaded));
        // Matikan layar memuat.
        setLoading(false);
        // Selesai.
        // Mode demo selesai di sini; kode Supabase di bawah tidak dijalankan.
        return;
      }

      // try: galat database ditangkap di catch.
      try {
        // Hapus pesan galat lama.
        setLoadError("");
        // Baca seluruh profil (profil, pengalaman, pendidikan, sertifikasi, penghargaan, skill) dari Supabase.
        const full = await profileService.getFullProfile(user!.id);
        // d: baris profil, atau objek kosong.
        const d = full.profile || {};
        // loaded: isian dengan nilai cadangan; email dari akun login.
        const loaded = {
          // Salin nama dari database ke bentuk formulir.
          full_name: d.full_name || "",
          // jabatan
          current_title: d.current_title || "",
          // lokasi
          location: d.location || "",
          // lama pengalaman
          experience_years: d.experience_years || 0,
          // telepon
          phone: d.phone || "",
          // email diambil dari akun login, bukan dari tabel profil
          email: user?.email || "",
          // tautan LinkedIn
          linkedin_url: d.linkedin_url || "",
          // tautan portofolio
          portfolio_url: d.portfolio_url || "",
        };
        // Simpan isian.
        setFormData(loaded);
        // Simpan salinan JSON pembanding.
        setSavedFormJson(JSON.stringify(loaded));
        // Simpan pengalaman.
        setWorkExps(full.workExperiences);
        // Simpan pendidikan.
        setEducations(full.education);
        // Simpan sertifikasi.
        setCerts(full.certifications);
        // Simpan penghargaan.
        setAchievements(full.achievements);
        // Simpan skill.
        setUserSkills(full.skills);
      // Bila gagal memuat:
      } catch (err: any) {
        // Catat galat di console developer.
        console.error("Error loading profile:", err);
        // Simpan pesan galat ramah pengguna.
        setLoadError(describeError(err, "Profil belum bisa dimuat."));
      // finally: layar memuat dimatikan apa pun hasilnya.
      } finally {
        // Matikan layar memuat apa pun hasilnya.
        setLoading(false);
      }
    }
    // Muat profil hanya bila sudah ada pengguna.
    if (user) loadProfile();
  // Dependensi [user, reloadKey]: muat saat pengguna sudah diketahui, dan muat ulang bila tombol Coba lagi menaikkan reloadKey. Kalau array dikosongkan, profil tidak termuat karena user masih kosong pada render pertama. Cara lain yang hasilnya sama: useQuery dari TanStack Query dengan kunci ['profile', user.id].
  }, [user, reloadKey]);

    // hasUnsavedChanges : true bila isian sekarang berbeda dari salinan terakhir yang tersimpan (dibandingkan lewat JSON.stringify).
  const hasUnsavedChanges =
    // Isian profil berbeda dari salinan tersimpan.
    (savedFormJson !== null && JSON.stringify(formData) !== savedFormJson) ||
    // Atau preferensi berbeda dari salinan tersimpan.
    (savedPrefsJson !== null && JSON.stringify(preferences) !== savedPrefsJson);

    // Efek peringatan sebelum tab ditutup: pemasang pendengar `beforeunload` hanya selama ada perubahan atau editor terbuka;
    // fungsi pembersih (return) melepasnya.
  useEffect(() => {
    // Tanpa perubahan dan tanpa editor terbuka, tidak perlu memasang peringatan.
    if (!hasUnsavedChanges && !hasOpenEditor) return;
    // onBeforeUnload: penangan sebelum tab ditutup.
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      // preventDefault memicu dialog konfirmasi browser.
      e.preventDefault();
      // Beberapa browser memerlukan returnValue terisi.
      e.returnValue = "";
    };
    // Pasang pendengar beforeunload.
    window.addEventListener("beforeunload", onBeforeUnload);
    // Pembersih: lepas pendengar.
    // Pembersih: lepas pendengar supaya peringatan tidak muncul lagi sesudah tersimpan atau pindah halaman.
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  // Dependensi: pasang atau lepas peringatan "perubahan belum disimpan" sesuai keadaan terbaru.
  }, [hasUnsavedChanges, hasOpenEditor]);

    // Memuat preferensi sekali saat user tersedia.
  useEffect(() => {
    // Muat preferensi sekali pengguna tersedia.
    if (user) loadPreferences();
  // Dependensi [user, loadPreferences]: muat preferensi begitu pengguna diketahui.
  }, [user, loadPreferences]);

    // changeStep : pindah langkah stepper. Ditolak bila langkah sama atau di luar 1-5, atau bila pindah dari langkah 2 atau 3 saat
    // masih ada formulir item yang terbuka (toast menyuruh menyimpan atau membatalkannya dulu). Mengatur arah animasi dan menyembunyikan kotak "selesai".
  const changeStep = (newStep: number, dir: 'next' | 'prev') => {
    // Tolak bila langkah sama atau di luar 1 sampai 5.
    if (newStep === step || newStep < 1 || newStep > steps.length) return;
    // Tolak bila pindah dari langkah 2 atau 3 saat ada editor terbuka.
    if ((step === 2 || step === 3) && hasOpenEditor) {
      // Beri tahu pengguna lewat toast.
      toast.error("Simpan atau batalkan formulir item yang masih terbuka dulu sebelum pindah langkah.");
      // Berhenti.
      return;
    }
    // Atur arah animasi.
    setDirection(dir);
    // Naikkan animKey.
    setAnimKey(prev => prev + 1);
    // Pindah langkah.
    setStep(newStep);
    // Sembunyikan kotak selesai.
    setFinished(false);
  };

    // handleSave (di bawah): menyimpan profil dasar dan preferensi. Langkah: (1) bangun baris `profiles` lewat buildProfileRow dan
    // kembali ke langkah 1 bila ada galat; (2) validasi preferensi dan kembali ke langkah 4 bila ada galat; (3) upsert ke `profiles`
    // (padanan SQL: INSERT ... ON CONFLICT (id) DO UPDATE); (4) simpan preferensi lewat backend hanya bila prefsState "ready";
    // (5) perbarui salinan tersimpan. Mengembalikan true bila semuanya tersimpan.
  // Menyimpan profil dasar dan preferensi. Mengembalikan true bila semuanya tersimpan.
  const handleSave = async (): Promise<boolean> => {
    // built: hasil membentuk baris profil (ok atau galat).
    const built = buildProfileRow(formData);
    // Bila isian tidak valid:
    if (!built.ok) {
      // simpan galat per kolom,
      setFormErrors(built.errors as Record<string, string>);
      // arah animasi mundur,
      setDirection('prev');
      // naikkan animKey,
      setAnimKey(prev => prev + 1);
      // kembali ke langkah 1,
      setStep(1);
      // beri tahu lewat toast,
      toast.error("Periksa kolom profil dasar yang ditandai merah.");
      // batalkan simpan.
      return false;
    }
    // Dari prefErrors hanya galat format gaji (dipasang saat mengetik) yang dibawa; galat lain dihitung ulang supaya
    // kolom yang sudah dibetulkan tidak terus memblokir simpan.
    // salaryParseErrors: hanya galat format gaji yang dibawa.
    const salaryParseErrors: typeof prefErrors = {};
    // Bawa galat gaji yang diinginkan.
    if (prefErrors.desired_salary) salaryParseErrors.desired_salary = prefErrors.desired_salary;
    // Bawa galat gaji sekarang.
    if (prefErrors.current_ctc) salaryParseErrors.current_ctc = prefErrors.current_ctc;
    // prefProblems: galat validasi preferensi digabung galat gaji.
    const prefProblems = { ...validatePreferences(preferences), ...salaryParseErrors };
    // Bila ada galat preferensi:
    if (Object.keys(prefProblems).length > 0) {
      // simpan galatnya,
      setPrefErrors(prefProblems);
      // arah animasi maju,
      setDirection('next');
      // naikkan animKey,
      setAnimKey(prev => prev + 1);
      // pindah ke langkah 4,
      setStep(4);
      // beri tahu lewat toast,
      toast.error("Periksa kolom preferensi yang ditandai merah.");
      // batalkan simpan.
      return false;
    }
    // Hapus galat profil lama.
    setFormErrors({});
    // Hapus galat preferensi lama.
    setPrefErrors({});
    // Nyalakan status menyimpan.
    setSaving(true);
    // try: galat Supabase ditangkap di catch di bawah.
    try {
      // Hanya akun nyata yang menulis ke database.
      if (!isMockMode()) {
        // Only real columns of `profiles`: `email` belongs to the login account, not to this table.
        // upsert ke tabel profiles: INSERT ... ON CONFLICT (id) DO UPDATE.
        // Padanan Eloquent: `Profile::updateOrCreate(['id' => $uid], $row)`. Cara lain: `.update(row).eq("id", uid)` (tidak membuat baris bila belum ada) atau `insert` lalu `update` bila konflik. Kalau diubah: bila `id: user?.id` dihapus, upsert tidak punya kunci konflik dan baris tidak terkait ke pengguna mana pun; bila `updated_at` dihapus, waktu pembaruan dari klien tidak ikut disimpan (kecuali ada trigger di database, tidak diperiksa di file ini).
        // SQL: INSERT INTO profiles (id, full_name, ...) VALUES (...) ON CONFLICT (id) DO UPDATE SET full_name = excluded.full_name, ...; (di MySQL: INSERT ... ON DUPLICATE KEY UPDATE)
        // Eloquent: Profile::updateOrCreate(['id' => auth()->id()], $data);
        // Cara lain yang hasilnya sama: .update(row).eq("id", user.id), asalkan barisnya pasti sudah ada. Kalau diubah menjadi insert biasa, simpan kedua gagal karena id sudah dipakai.
        const { error } = await supabase.from("profiles").upsert({
          // id: id pengguna.
          id: user?.id,
          // Isi baris profil yang sudah divalidasi.
          ...built.row,
          // Waktu pembaruan sekarang.
          updated_at: new Date().toISOString(),
        });
        // Bila galat, lempar ke catch.
        if (error) throw error;
      }
    // Galat simpan profil: berhenti, preferensi tidak ikut disimpan.
    } catch (err: any) {
      // Beri tahu profil belum tersimpan.
      toast.error(`Profil belum tersimpan. ${describeError(err, "Coba lagi.")}`);
      // Matikan status menyimpan.
      setSaving(false);
      // Batalkan simpan.
      return false;
    }

    // Profil sudah tersimpan; preferensi disimpan terpisah supaya galatnya bisa dijelaskan sendiri.
    // Akun nyata: simpan preferensi terpisah.
    if (!isMockMode()) {
      // Bila preferensi belum siap dimuat:
      if (prefsState !== "ready") {
        // Peringatan: profil tersimpan tetapi preferensi belum.
        // Beri tahu bahwa profil sudah tersimpan tetapi preferensi belum.
        toast.warning(
          // Pesan dipilih menurut keadaan: masih memuat,
          prefsState === "loading"
            // pesan untuk keadaan masih memuat,
            ? "Profil tersimpan. Preferensi kerja masih dimuat, tunggu sebentar lalu tekan Simpan lagi."
            // atau gagal dimuat.
            : "Profil tersimpan, tetapi preferensi kerja belum disimpan karena belum bisa dimuat. Buka langkah Preferensi lalu muat ulang.",
        );
        // Matikan status menyimpan.
        setSaving(false);
        // Batalkan simpan.
        return false;
      }
      // try: galat backend ditangkap di catch di bawah.
      try {
        // Simpan preferensi ke backend.
        await automationApi.updateSettings(preferencesToSettings(preferences));
      // Profil sudah tersimpan; hanya preferensi yang gagal.
      } catch (err) {
        // Beri tahu preferensi gagal tersimpan.
        toast.error(`Profil tersimpan, tetapi preferensi kerja belum. ${describeApiError(err, "Coba simpan lagi.")}`);
        // Matikan status menyimpan.
        setSaving(false);
        // Batalkan simpan.
        return false;
      }
    }
    // Toast sukses.
    toast.success("Profil dan preferensi tersimpan.");
    // Perbarui salinan JSON isian.
    setSavedFormJson(JSON.stringify(formData));
    // Perbarui salinan JSON preferensi.
    setSavedPrefsJson(JSON.stringify(preferences));
    // Matikan status menyimpan.
    setSaving(false);
    // Berhasil.
    return true;
  };

    // handleFinish : tombol "Simpan & Selesai"; bila handleSave sukses, tampilkan kotak langkah lanjut.
  const handleFinish = async () => {
    // Bila simpan berhasil, tampilkan kotak langkah lanjut.
    if (await handleSave()) setFinished(true);
  };

    // handleImported (di bawah): dipanggil kartu impor sesudah pengguna menyetujui impor PDF. Menambal hanya kolom profil dasar yang
    // kosong; di mode demo menambahkan baris yang dibuat di memori; selain itu memuat ulang semua bagian dari database.
  // Sesudah impor PDF LinkedIn: ambil ulang daftar dari database (mode demo: tambahkan baris yang dibuat di memori)
  // dan isi hanya kolom profil dasar yang masih kosong, supaya ketikan yang belum disimpan tidak tertimpa.
  const handleImported = useCallback(async (result: CommitResult) => {
    // Terapkan penambal profil dasar dari hasil impor (hanya kolom kosong).
    setFormData((prev) => applyProfilePatch(prev, result.profilePatch));
    // Mode demo: tambahkan baris yang dibuat ke memori.
    if (isMockMode()) {
      // Pengalaman baru di depan.
      setWorkExps((prev) => [...(result.created.experiences as any[]), ...prev]);
      // Pendidikan baru di depan.
      setEducations((prev) => [...(result.created.education as any[]), ...prev]);
      // Sertifikasi baru di depan.
      setCerts((prev) => [...(result.created.certifications as any[]), ...prev]);
      // Penghargaan: baris baru di depan, lalu baris lama yang diisi penambal.
      setAchievements((prev) => [
        ...(result.created.achievements as any[]),
        ...prev.map((a) => {
          // Cari apakah baris ini ikut dilengkapi.
          const fill = result.filled.achievements.find((f) => f.id === a.id);
          // Bila ya, gabungkan (`...a` isi lama, `...fill.patch` isi tambahan); bila tidak, biarkan.
          return fill ? { ...a, ...fill.patch } : a;
        }),
      ]);
      // Skill baru di depan.
      setUserSkills((prev) => [...(result.created.skills as any[]), ...prev]);
      // Selesai.
      return;
    }
    // Akun nyata: baca ulang semua bagian dari database.
    const full = await profileService.getFullProfile(user!.id);
    // Simpan pengalaman.
    setWorkExps(full.workExperiences);
    // Simpan pendidikan.
    setEducations(full.education);
    // Simpan sertifikasi.
    setCerts(full.certifications);
    // Simpan penghargaan.
    setAchievements(full.achievements);
    // Simpan skill.
    setUserSkills(full.skills);
  // Dependensi [user]: fungsi dibuat ulang bila pengguna berganti.
  }, [user]);

    // CRUD tiap bagian profil. Pola sama untuk pengalaman, pendidikan, penghargaan, dan skill: fungsi `saveXxx(row, id)` (id null =
    // tambah baru, selain itu ubah) memanggil profileService, lalu memperbarui daftar lokal (ganti baris lama atau taruh baris
    // baru di depan) dan memberi toast; `deleteXxx(id)` menghapus lalu menyaring daftar lokal. Di mode demo tidak ada panggilan
    // database dan id dibuat acak oleh newMockId.
  // ---- Experience / education / skills: each change is saved right away (no "Simpan" needed) ----
  // newMockId: membuat id acak untuk mode demo.
  const newMockId = (prefix: string) => `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  // saveExperience: tambah (id null) atau ubah pengalaman.
  const saveExperience = useCallback(async (row: ExperienceRow, id: string | null) => {
    // saved: baris hasil simpan.
    let saved: any;
    // Mode demo: bentuk baris di memori.
    // Mode demo: buat baris di memori saja.
    if (isMockMode()) {
      // Gabungkan baris lama (bila mengedit) dengan isian baru, beri id dan pemilik.
      saved = { ...(workExps.find((x) => x.id === id) ?? {}), ...row, id: id ?? newMockId("exp"), user_id: user?.id };
    } else {
      // Akun nyata: update bila ada id, selain itu create.
      const res = id ? await profileService.updateWorkExperience(id, row) : await profileService.createWorkExperience(row);  // id ada = UPDATE work_experiences SET ... WHERE id = :id (Eloquent: ->update); id kosong = INSERT (Eloquent: WorkExperience::create)
      // Bila ada galat, lempar.
      if (res.error) throw new Error(res.error.message);
      // saved: baris dari database.
      saved = res.data;
    }
    // Ganti baris yang diubah, atau tambahkan di depan.
    setWorkExps((prev) => (id ? prev.map((x) => (x.id === id ? saved : x)) : [saved, ...prev]));
    // Toast sukses.
    toast.success(id ? "Pengalaman diperbarui." : "Pengalaman ditambahkan.");
  // Dependensi [user, workExps] agar fungsi membaca daftar terbaru. Kalau array dikosongkan, mode demo menggabungkan dengan daftar lama.
  }, [user, workExps]);

  // deleteExperience: menghapus satu pengalaman.
  const deleteExperience = useCallback(async (id: string) => {
    // Akun nyata: hapus di database dulu.
    if (!isMockMode()) {
      // Panggil layanan hapus.
      const res = await profileService.deleteWorkExperience(id);  // SQL: DELETE FROM work_experiences WHERE id = :id; Eloquent: WorkExperience::destroy($id)
      // Bila galat, tampilkan toast dan berhenti.
      if (res.error) { toast.error(`Belum terhapus. ${describeError(res.error, "Coba lagi.")}`); return; }
    }
    // Buang dari daftar lokal.
    setWorkExps((prev) => prev.filter((x) => x.id !== id));
    // Toast sukses.
    toast.success("Pengalaman dihapus.");
  // Dependensi [] karena memakai bentuk setState((prev) => ...), tidak perlu membaca state dari luar.
  }, []);

  // saveEducation: tambah atau ubah pendidikan.
  const saveEducation = useCallback(async (row: EducationRow, id: string | null) => {
    // saved: baris hasil simpan.
    let saved: any;
    // Mode demo: bentuk baris di memori.
    // Mode demo.
    if (isMockMode()) {
      // Buat baris pendidikan di memori.
      saved = { ...(educations.find((x) => x.id === id) ?? {}), ...row, id: id ?? newMockId("edu"), user_id: user?.id };
    } else {
      // Akun nyata: update atau create.
      const res = id ? await profileService.updateEducation(id, row) : await profileService.createEducation(row);  // id ada = UPDATE education; kosong = INSERT education (Eloquent: Education::updateOrCreate)
      // Bila ada galat, lempar.
      // Galat dilempar agar kartu editor menampilkan pesannya.
      if (res.error) throw new Error(res.error.message);
      // Baris yang tersimpan menurut database (sudah ada id).
      saved = res.data;
    }
    // Ganti baris yang diubah, atau tambahkan di depan.
    setEducations((prev) => (id ? prev.map((x) => (x.id === id ? saved : x)) : [saved, ...prev]));
    // Toast sukses.
    toast.success(id ? "Pendidikan diperbarui." : "Pendidikan ditambahkan.");
  // Dependensi [user, educations].
  }, [user, educations]);

  // deleteEducation: menghapus satu pendidikan.
  const deleteEducation = useCallback(async (id: string) => {
    // Akun nyata: hapus di database dulu.
    if (!isMockMode()) {
      // Panggil layanan hapus.
      const res = await profileService.deleteEducation(id);
      // Bila galat, tampilkan toast dan berhenti.
      if (res.error) { toast.error(`Belum terhapus. ${describeError(res.error, "Coba lagi.")}`); return; }
    }
    // Buang dari daftar lokal.
    setEducations((prev) => prev.filter((x) => x.id !== id));
    // Toast sukses.
    toast.success("Pendidikan dihapus.");
  // Dependensi [] seperti hapus pengalaman.
  }, []);

  // saveAchievement: tambah atau ubah penghargaan.
  const saveAchievement = useCallback(async (row: AchievementRow, id: string | null) => {
    // saved: baris hasil simpan.
    let saved: any;
    // Mode demo: bentuk baris di memori.
    // Mode demo.
    if (isMockMode()) {
      // Buat baris penghargaan di memori.
      saved = { ...(achievements.find((x) => x.id === id) ?? {}), ...row, id: id ?? newMockId("ach"), user_id: user?.id };
    } else {
      // Akun nyata: update atau create.
      const res = id ? await profileService.updateAchievement(id, row) : await profileService.createAchievement(row);
      // Bila ada galat, lempar.
      // Galat dilempar ke kartu editor.
      if (res.error) throw new Error(res.error.message);
      // Hasil dari database.
      saved = res.data;
    }
    // Ganti baris yang diubah, atau tambahkan di depan.
    setAchievements((prev) => (id ? prev.map((x) => (x.id === id ? saved : x)) : [saved, ...prev]));
    // Toast sukses.
    toast.success(id ? "Penghargaan atau publikasi diperbarui." : "Penghargaan atau publikasi ditambahkan.");
  // Dependensi [user, achievements].
  }, [user, achievements]);

  // deleteAchievement: menghapus satu penghargaan.
  const deleteAchievement = useCallback(async (id: string) => {
    // Akun nyata: hapus di database dulu.
    if (!isMockMode()) {
      // Panggil layanan hapus.
      const res = await profileService.deleteAchievement(id);
      // Bila galat, tampilkan toast dan berhenti.
      if (res.error) { toast.error(`Belum terhapus. ${describeError(res.error, "Coba lagi.")}`); return; }
    }
    // Buang dari daftar lokal.
    setAchievements((prev) => prev.filter((x) => x.id !== id));
    // Toast sukses.
    toast.success("Penghargaan atau publikasi dihapus.");
  // Dependensi [].
  }, []);

  // saveSkill: tambah atau ubah skill.
  const saveSkill = useCallback(async (row: SkillRow, id: string | null) => {
    // saved: baris hasil simpan.
    let saved: any;
    // Mode demo: bentuk baris di memori.
    // Mode demo.
    if (isMockMode()) {
      // Buat baris skill di memori.
      saved = { ...(userSkills.find((x) => x.id === id) ?? {}), ...row, id: id ?? newMockId("sk"), user_id: user?.id };
    } else {
      // Akun nyata: update atau create.
      const res = id ? await profileService.updateSkill(id, row) : await profileService.createSkill(row);
      // Bila ada galat, lempar.
      // Galat dilempar ke kartu editor.
      if (res.error) throw new Error(res.error.message);
      // Hasil dari database.
      saved = res.data;
    }
    // Ganti baris yang diubah, atau tambahkan di depan.
    setUserSkills((prev) => (id ? prev.map((x) => (x.id === id ? saved : x)) : [saved, ...prev]));
    // Toast sukses.
    toast.success(id ? "Skill diperbarui." : "Skill ditambahkan.");
  // Dependensi [user, userSkills].
  }, [user, userSkills]);

  // deleteSkill: menghapus satu skill.
  const deleteSkill = useCallback(async (id: string) => {
    // Akun nyata: hapus di database dulu.
    if (!isMockMode()) {
      // Panggil layanan hapus.
      const res = await profileService.deleteSkill(id);
      // Bila galat, tampilkan toast dan berhenti.
      if (res.error) { toast.error(`Belum terhapus. ${describeError(res.error, "Coba lagi.")}`); return; }
    }
    // Buang dari daftar lokal.
    setUserSkills((prev) => prev.filter((x) => x.id !== id));
    // Toast sukses.
    toast.success("Skill dihapus.");
  // Dependensi [].
  }, []);

    // Menandai banner sambutan sudah dilihat begitu ia tampil (supaya hanya tampil penuh sekali).
  useEffect(() => {
    // Tampil penuh sekali saja: tandai sudah dilihat begitu banner muncul.
    // Bila datang lewat ?welcome=1 dan belum pernah dilihat, tulis penanda sudah dilihat.
    if (welcome === 1 && !welcomeSeenAtMount) writeFlag(browserStore(), WELCOME_SEEN_KEY);
  // Dependensi [welcome, welcomeSeenAtMount]: tandai sambutan sudah dilihat satu kali.
  }, [welcome, welcomeSeenAtMount]);

    // Layar pemuatan awal.
  if (loading) {
    // Kembalikan layar memuat.
    return (
      // Kerangka halaman.
      <AppShell>
        {/* Wadah tengah layar. */}
        <div className="flex items-center justify-center h-[60vh]">
          {/* Spinner berputar. */}
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      </AppShell>
    );
  }

    // Nilai turunan untuk tampilan: nama tampil (nama lengkap atau bagian email sebelum tanda "at"), kelas animasi, dan kekurangan profil
    // untuk draf AI (hanya dihitung setelah profil selesai dimuat agar pengingat tidak berkedip).
  const displayName = formData.full_name || user?.email?.split("@")[0] || "User";
  // animClass: kelas animasi sesuai arah.
  const animClass = direction === 'next' ? 'animate-slide-right' : 'animate-slide-left';

  // Kurang apa untuk draf AI: dihitung hanya setelah profil selesai dimuat, supaya pengingat tidak berkedip.
  // profileMissing: daftar kekurangan profil (kosong selama memuat atau galat).
  const profileMissing = loading || loadError
    // Selagi memuat atau gagal, jangan tampilkan daftar kekurangan.
    ? []
    // profileGaps (src/lib) menghitung bagian profil yang masih kosong.
    : profileGaps({
        // nama
        full_name: formData.full_name,
        // jabatan
        current_title: formData.current_title,
        // jumlah skill
        skills: userSkills.length,
        // jumlah pengalaman
        experiences: workExps.length,
        // jumlah pendidikan
        education: educations.length,
      // yang dipakai hanya daftar kekurangannya
      }).missing;
    // bannerMode : "full" (sambutan penuh sekali), "reminder" (pengingat ringkas selama profil belum lengkap), atau tidak tampil.
  // bannerMode: full, reminder, atau tidak ada, dari parameter di bawah.
  const bannerMode = welcomeMode({
    // welcomeParam: apakah datang lewat ?welcome=1.
    welcomeParam: welcome === 1,
    // seen: apakah sambutan sudah pernah dilihat.
    seen: welcomeSeenAtMount,
    // reminderDismissed: apakah pengingat sudah ditutup.
    reminderDismissed: reminderClosed,
    // incomplete: apakah profil masih kurang.
    incomplete: profileMissing.length > 0,
  });
  // showFullWelcome: banner penuh tampil bila mode full dan masih terbuka.
  const showFullWelcome = bannerMode === "full" && welcomeOpen;
  // showReminder: pengingat tampil bila mode reminder.
  const showReminder = bannerMode === "reminder";

  // closeWelcome: menutup banner sambutan.
  const closeWelcome = () => {
    // Tulis penanda sudah dilihat.
    writeFlag(browserStore(), WELCOME_SEEN_KEY);
    // Tutup banner.
    setWelcomeOpen(false);
  };
  // closeReminder: menutup pengingat.
  const closeReminder = () => {
    // Tulis penanda pengingat ditutup.
    writeFlag(browserStore(), REMINDER_DISMISSED_KEY);
    // Simpan di state.
    setReminderClosed(true);
  };

    // STRUKTUR TAMPILAN (JSX di bawah): kepala halaman dengan penanda "Ada perubahan belum disimpan"; banner sambutan atau
    // pengingat; ErrorState bila gagal memuat; kartu CV (ResumeCard) dan kartu impor (LinkedInImportCard); dua kolom:
    // KIRI stepper dan isi langkah (Step1Basic, ExperienceEditor, tiga editor di langkah 3, Step4Preferences, Step5Review)
    // dengan tombol Kembali, Simpan, Lanjut atau Simpan dan Selesai; KANAN pratinjau CV hidup, kartu CV, dan dokumen tambahan.
  // Gambar halaman.
  return (
    // Seluruh halaman dibungkus kerangka AppShell.
    <AppShell>
      {/* Sisipkan teks CSS keyframes animasi ke halaman. */}
      <style>{slideInRight}</style>

      {/* Kepala halaman. */}
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        {/* Kolom judul. */}
        <div>
          {/* Judul halaman. */}
          <h1 className="text-2xl md:text-3xl font-bold">Profil Saya</h1>
          {/* Kalimat penjelas. */}
          <p className="text-muted-foreground text-sm mt-1">Isi sekali, dipakai untuk semua lamaran.</p>
        </div>
        {/* Penanda perubahan belum disimpan, hanya bila ada perubahan atau editor terbuka. */}
        {(hasUnsavedChanges || hasOpenEditor) && (
          // Kotak penanda; role status untuk pembaca layar.
          <div role="status" className="inline-flex items-center gap-2 rounded-xl border-2 border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900">
            {/* Ikon peringatan. */}
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {/* Teks pengingat belum disimpan. */}
            <span>Ada perubahan belum disimpan</span>
            {/* Tombol Simpan sekarang, hanya bila ada perubahan isian. */}
            {hasUnsavedChanges && (
              // Tombol: onClick memanggil handleSave; mati selama menyimpan.
              // type: Bukan tombol kirim.
              // disabled: Mati selagi menyimpan.
              // onClick: Klik menyimpan; `void` berarti hasil promise tidak ditunggu.
              // className: Kelas tampilan.
              <button
                type="button"
                disabled={saving}
                onClick={() => { void handleSave(); }}
                className="min-h-11 px-2 font-semibold text-[#0A5BE0] underline underline-offset-2 disabled:opacity-50"
              >
                {/* Teks tombol. */}
                Simpan sekarang
              </button>
            )}
          </div>
        )}
      </header>

      {/* Banner sambutan: penuh sekali (daftar atau masuk pertama), sesudah itu pengingat ringkas selama profil belum lengkap */}
      {/* Banner sambutan penuh. */}
      {showFullWelcome && (
        // Kotak banner.
        <section aria-labelledby="welcome-heading" className="mb-6 rounded-2xl border-2 border-[#0A5BE0]/30 bg-[#0A5BE0]/5 p-5">
          {/* Baris judul sambutan dan tombol tutup. */}
          <div className="flex items-start justify-between gap-3">
            {/* Kolom teks. */}
            <div>
              {/* Judul sambutan. */}
              <h2 id="welcome-heading" className="text-lg font-bold">{WELCOME_HEADING}</h2>
              {/* Kalimat pembuka. */}
              <p className="mt-1 text-sm text-muted-foreground">{WELCOME_LEAD}</p>
            </div>
            {/* type: Bukan tombol kirim. */}
            {/* onClick: Klik menutup sambutan. */}
            {/* className: Kelas tampilan. */}
            <button
              type="button"
              onClick={closeWelcome}
              className="min-h-11 shrink-0 rounded-lg px-3 text-sm font-medium text-[#0A5BE0] hover:bg-[#0A5BE0]/10"
            >
              {/* Teks tombol. */}
              {WELCOME_CLOSE_LABEL}
            </button>
          </div>
          {/* Anjuran mengunggah CV. */}
          <p className="mt-3 text-sm font-semibold">{WELCOME_CV_LINE}</p>
          {/* Daftar langkah bernomor. */}
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
            {/* Daftar langkah onboarding dari WELCOME_STEPS. */}
            {/* Satu butir per langkah. */}
            {WELCOME_STEPS.map((t) => <li key={t}>{t}</li>)}
          </ol>
          {/* Penegasan bahwa tidak ada lamaran dikirim tanpa persetujuan. */}
          <p className="mt-3 text-xs text-muted-foreground">{WELCOME_NO_SEND_LINE}</p>
        </section>
      )}
      {/* Pengingat ringkas selama profil belum lengkap. */}
      {showReminder && (
        // Kotak pengingat.
        <section aria-labelledby="profile-reminder-heading" data-testid="profile-reminder" className="mb-6 flex items-start justify-between gap-3 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4">
          {/* Kolom teks pengingat. */}
          <div>
            {/* Judul pengingat. */}
            <h2 id="profile-reminder-heading" className="text-sm font-bold text-amber-900">{REMINDER_HEADING}</h2>
            {/* Paragraf daftar kekurangan. */}
            <p className="mt-1 text-xs text-amber-900">
              {/* Teks pengingat dan daftar kekurangan. */}
              {/* Menggabungkan nama bagian yang kurang menjadi satu kalimat. */}
              {REMINDER_LEAD} {profileMissing.map((m) => m.replace(/\.$/, "")).join("; ")}.
            </p>
          </div>
          {/* type: Bukan tombol kirim. */}
          {/* onClick: Menutup pengingat. */}
          {/* className: Kelas tampilan. */}
          <button
            type="button"
            onClick={closeReminder}
            className="min-h-11 shrink-0 rounded-lg px-3 text-sm font-medium text-amber-900 hover:bg-amber-100"
          >
            {/* Teks tombol. */}
            {REMINDER_CLOSE_LABEL}
          </button>
        </section>
      )}

      {/* Kotak galat bila profil gagal dimuat. */}
      {loadError && (
        // ErrorState: onRetry menyalakan loading dan menaikkan reloadKey.
        // className: Jarak bawah.
        // title: Judul kotak galat.
        // message: Pesan galat, plus peringatan data mungkin tidak lengkap.
        // onRetry: Coba lagi: nyalakan penanda memuat dan naikkan reloadKey sehingga useEffect memuat ulang.
        <ErrorState
          className="mb-4"
          title="Profil belum bisa dimuat"
          message={`${loadError} Data yang tampil di bawah belum tentu lengkap.`}
          onRetry={() => { setLoading(true); setReloadKey((k) => k + 1); }}
        />
      )}

      {/* Aksi pertama: satu titik unggah CV. Impor PDF LinkedIn jadi opsi kedua di bawahnya. */}
      {/* Kartu CV hanya bila ada pengguna. */}
      {user && (
        // Kartu dokumen (CV) hanya untuk pengguna login.
        <div className="mb-6">
          {/* ResumeCard: setelah unggah, picu impor lewat kartu impor (importRef). */}
          <ResumeCard userId={user.id} onUploaded={(file, consented) => { void importRef.current?.startFromCv(file, consented); }} />
        </div>
      )}

      {/* Kartu impor profil dari PDF, hanya bila ada pengguna. */}
      {user && (
        // LinkedInImportCard: props memberi data yang sudah ada, alasan nonaktif, dan callback sesudah impor.
        // userId: id pemilik data.
        // existing: Data yang sudah ada, agar impor tidak membuat duplikat.
        // disabledReason: Impor dimatikan bila profil belum termuat penuh.
        // onImported: Dipanggil sesudah impor tersimpan.
        <LinkedInImportCard
          ref={importRef}
          secondary
          userId={user.id}
          existing={{ basic: formData, experiences: workExps, education: educations, certifications: certs, achievements, skills: userSkills }}
          disabledReason={loadError ? "Profilmu belum termuat penuh, jadi data yang sudah ada belum bisa dicek. Muat ulang profil dulu." : undefined}
          onImported={handleImported}
        />
      )}

      {/* Dua kolom: formulir di kiri, pratinjau di kanan. */}
      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        {/* LEFT: Form Card */}
        {/* Kartu formulir. */}
        <div className="glass rounded-2xl p-5 md:p-6 overflow-hidden">
          
          {/* Stepper: nama langkah terlihat di bawah ikon */}
          {/* Stepper lima langkah. */}
          <ol aria-label="Langkah mengisi profil" className="mb-6 grid grid-cols-5">
            {/* .map menggambar satu langkah per entri steps. */}
            {steps.map((s, i) => {
              // Icon: komponen ikon langkah.
              const Icon = s.icon;
              // isActive: langkah ini yang sedang dibuka.
              const isActive = step === s.id;
              // isCompleted: langkah ini sudah lewat.
              const isCompleted = step > s.id;
              // Kembalikan satu titik langkah.
              return (
                // Satu langkah.
                <li key={s.id} className="relative flex flex-col items-center">
                  {/* Garis penghubung ke langkah berikutnya, kecuali langkah terakhir. */}
                  {i < steps.length - 1 && (
                    // Garis penghubung ke langkah berikutnya.
                    <div aria-hidden="true" className={`absolute left-1/2 top-[21px] h-1 w-full rounded-full transition-all duration-500 ${
                      // Biru bila langkah sudah lewat.
                      isCompleted ? 'bg-[#0A5BE0]' : 'bg-black/[6%]'
                    // Akhir elemen garis.
                    }`} />
                  )}
                  {/* Tombol langkah: onClick memanggil changeStep; aria-label menjelaskan status langkah. */}
                  {/* type: Bukan tombol kirim. */}
                  {/* onClick: Klik pindah ke langkah itu; arah animasi ditentukan maju atau mundur. */}
                  {/* aria-current: Menandai langkah aktif. */}
                  {/* aria-label: Nama tombol lengkap untuk pembaca layar. */}
                  {/* className: Kelas tampilan. */}
                  {/* style: Animasi denyut pada langkah aktif. */}
                  <button
                    type="button"
                    onClick={() => changeStep(s.id, s.id > step ? 'next' : 'prev')}
                    aria-current={isActive ? "step" : undefined}
                    aria-label={`Langkah ${s.id}: ${s.label}${s.optional ? ", opsional" : ""}${isCompleted ? ", selesai" : isActive ? ", sedang dibuka" : ""}`}
                    className={`relative z-10 min-h-11 min-w-11 rounded-full grid place-items-center text-sm font-bold transition-all duration-300 ${
                      // Bila aktif:
                      isActive 
                        // biru penuh dan membesar.
                        ? 'bg-[#0A5BE0] text-white shadow-lg scale-110' 
                        // Bila sudah selesai:
                        : isCompleted 
                          // biru muda.
                          ? 'bg-[#0A5BE0]/20 text-[#0A5BE0] border-2 border-[#0A5BE0] hover:bg-[#0A5BE0]/30' 
                          // Belum dikunjungi: abu-abu.
                          : 'bg-black/[4%] text-muted-foreground border-2 border-black/[8%] hover:border-[#0A5BE0]/40'
                    // Akhir template string.
                    }`}
                    style={isActive ? { animation: 'pulse-ring 2s infinite' } : {}}
                  >
                    {/* Ikon centang bila selesai, ikon langkah bila belum. */}
                    {isCompleted ? <CheckCircle2 className="h-5 w-5" /> : <Icon className="h-4 w-4" />}
                  </button>
                  {/* Nama langkah di bawah ikon. */}
                  <span aria-hidden="true" className={`mt-1.5 text-center text-xs leading-tight ${isActive ? 'font-semibold text-[#0A5BE0]' : 'text-muted-foreground'}`}>
                    {/* Nama langkah. */}
                    {s.label}
                    {s.optional && <span className="block font-normal">opsional</span>}
                  </span>
                </li>
              );
            })}
          </ol>

          {/* Step Info */}
          {/* Info langkah. */}
          <div className="mb-5">
            {/* Baris penanda langkah. */}
            <div className="flex items-center gap-2">
              {/* Penanda "Langkah X dari 5". */}
              <span className="text-xs font-semibold text-[#0A5BE0] bg-[#0A5BE0]/10 px-2.5 py-1 rounded-full">
                {/* Posisi langkah sekarang. */}
                Langkah {step} dari {steps.length}: {steps[step - 1].label}
              </span>
              {/* Penanda opsional, hanya bila langkah boleh dilewati. */}
              {steps[step - 1].optional && (
                // Label bila langkah boleh dilewati.
                <span className="text-xs font-semibold text-amber-800 bg-amber-100 px-2.5 py-1 rounded-full">
                  {/* Teksnya. */}
                  Opsional, boleh dilewati
                </span>
              )}
              {/* Penanda Selesai di langkah terakhir. */}
              {step === 5 && (
                // Lencana di langkah terakhir.
                <span className="text-xs font-semibold text-green-700 bg-green-100 px-2.5 py-1 rounded-full flex items-center gap-1">
                  {/* Ikon dan teks. */}
                  <Sparkles className="h-3 w-3" /> Selesai
                </span>
              )}
            </div>
            {/* Judul langkah. */}
            <h2 className="mt-2 text-xl font-bold">{steps[step-1].label}{steps[step-1].optional ? " (opsional)" : ""}</h2>
            {/* Kalimat penjelas langkah; hanya satu cabang yang tampil. */}
            <p className="mt-1 text-sm text-muted-foreground">
              {/* Petunjuk langkah 1: data diri. */}
              {step === 1 && "Ceritakan tentang dirimu. Agen akan menggunakan ini untuk personalisasi lamaran."}
              {/* Petunjuk langkah 2: pengalaman. */}
              {step === 2 && "Tambahkan pengalaman kerja. Setiap entri langsung tersimpan saat kamu menekan Simpan di kartunya. Belum pernah bekerja? Boleh dikosongkan."}
              {/* Petunjuk langkah 3: pendidikan dan skill. */}
              {step === 3 && "Lengkapi pendidikan, skills, serta penghargaan dan publikasi. Setiap entri langsung tersimpan saat kamu menekan Simpan di kartunya."}
              {/* Petunjuk langkah 4: preferensi. */}
              {step === 4 && "Atur preferensi kerja. Semuanya boleh dikosongkan; pilihan yang kamu isi dipakai agen saat mencari lowongan dan mengisi formulir."}
              {/* Petunjuk langkah 5: tinjauan. */}
              {step === 5 && "Periksa profilmu, lalu tekan Simpan & Selesai."}
            </p>
          </div>

          {/* Step Content with Animation */}
          {/* Wadah isi langkah; key=animKey memutar ulang animasi tiap pindah langkah. */}
          {/* key berganti membuat React memasang ulang isi, sehingga animasi diputar lagi. */}
          {/* className: Tinggi minimum agar halaman tidak melompat. */}
          {/* style: Gaya animasi. */}
          <div 
            key={animKey}
            className="min-h-[300px]"
            style={{
              // Arah maju:
              animation: direction === 'next' 
                // geser dari kanan.
                ? 'slideInRight 0.35s cubic-bezier(0.4, 0, 0.2, 1)' 
                // Arah mundur: geser dari kiri.
                : 'slideInLeft 0.35s cubic-bezier(0.4, 0, 0.2, 1)',
            }}
          >
            {/* Langkah 1: formulir profil dasar. */}
            {step === 1 && <Step1Basic formData={formData} setFormData={setFormData} errors={formErrors} />}
            {/* Langkah 2: editor pengalaman. */}
            {step === 2 && <ExperienceEditor items={workExps} onSave={saveExperience} onDelete={deleteExperience} onEditingChange={onExpEditing} />}
            {/* Langkah 3: tiga bagian. */}
            {step === 3 && (
              // Isi langkah 3.
              <div className="space-y-6">
                {/* Bagian pendidikan. */}
                <section aria-labelledby="edu-heading">
                  {/* Judul bagian pendidikan. */}
                  <h3 id="edu-heading" className="text-sm font-semibold flex items-center gap-2 mb-3">
                    {/* Ikon dan teks. */}
                    <GraduationCap className="h-4 w-4 text-[#0A5BE0]" /> Pendidikan
                  </h3>
                  {/* Editor pendidikan. */}
                  <EducationEditor items={educations} onSave={saveEducation} onDelete={deleteEducation} onEditingChange={onEduEditing} />
                </section>
                {/* Bagian skill. */}
                <section aria-labelledby="skill-heading">
                  {/* Judul bagian skill. */}
                  <h3 id="skill-heading" className="text-sm font-semibold flex items-center gap-2 mb-3">
                    {/* Ikon dan teks. */}
                    <Wrench className="h-4 w-4 text-[#0A5BE0]" /> Skills &amp; Keahlian
                  </h3>
                  {/* Editor skill. */}
                  <SkillsEditor items={userSkills} onSave={saveSkill} onDelete={deleteSkill} onEditingChange={onSkillEditing} />
                </section>
                {/* Bagian penghargaan. */}
                <section aria-labelledby="ach-heading">
                  {/* Judul bagian penghargaan. */}
                  <h3 id="ach-heading" className="text-sm font-semibold flex items-center gap-2 mb-3">
                    {/* Ikon dan teks judul. */}
                    <Trophy className="h-4 w-4 text-[#0A5BE0]" /> Penghargaan dan Publikasi
                  </h3>
                  {/* Editor penghargaan. */}
                  <AchievementEditor items={achievements} onSave={saveAchievement} onDelete={deleteAchievement} onEditingChange={onAchEditing} />
                </section>
              </div>
            )}
            {/* Langkah 4: preferensi. */}
            {step === 4 && (
              // Step4Preferences: props memberi nilai, penyetel, galat, status pemuatan, dan tombol coba lagi.
              // preferences: Nilai preferensi saat ini.
              // setPreferences: Fungsi pengubahnya, supaya komponen anak bisa memperbarui state milik induk.
              // errors: Galat per kolom.
              // onSalaryError: Dipanggil anak saat format gaji salah atau sudah benar.
              // state: Keadaan pemuatan preferensi.
              // loadError: Pesan galat pemuatan.
              // onRetry: Aksi coba lagi.
              <Step4Preferences
                preferences={preferences}
                setPreferences={setPreferences}
                errors={prefErrors}
                onSalaryError={(key, message) => setPrefErrors((prev) => {
                  // Salin objek galat lama.
                  const next = { ...prev };
                  // Ada pesan: pasang pada kolom itu.
                  if (message) next[key] = message;
                  // Tidak ada pesan: hapus galat kolom itu.
                  else delete next[key];
                  // Kembalikan objek baru supaya React menggambar ulang.
                  return next;
                })}
                state={prefsState}
                loadError={prefsError}
                onRetry={loadPreferences}
              />
            )}
            {/* Langkah 5: periksa. */}
            {step === 5 && (
              // Fragmen: pembungkus tanpa elemen HTML tambahan.
              <>
                {/* Kotak langkah lanjut sesudah Simpan dan Selesai. */}
                {finished && (
                  // FinishedNextSteps: menampilkan kekurangan profil dan tombol memperbaiki.
                  // onFix: Tombol perbaiki kembali ke langkah 1.
                  <FinishedNextSteps
                    missing={profileGaps({
                      // nama
                      full_name: formData.full_name,
                      // jabatan
                      current_title: formData.current_title,
                      // jumlah skill
                      skills: userSkills.length,
                      // jumlah pengalaman
                      experiences: workExps.length,
                      // jumlah pendidikan
                      education: educations.length,
                    // yang dikirim hanya daftar kekurangan
                    }).missing}
                    onFix={() => changeStep(1, 'prev')}
                  />
                )}
                {/* Step5Review: ringkasan seluruh isian untuk diperiksa. */}
                <Step5Review formData={formData} workExps={workExps} educations={educations} userSkills={userSkills} preferences={preferences} />
              </>
            )}
          </div>

          {/* Navigation Buttons */}
          {/* Petunjuk tombol Simpan sesuai langkah. */}
          <p id="profile-save-hint" className="mt-6 text-xs text-muted-foreground">{saveHintFor(step)}</p>
          {/* Baris tombol navigasi. */}
          <div className="mt-2 flex justify-between items-center pt-4 border-t border-black/[6%]">
            {/* Tombol Kembali: onClick pindah ke langkah sebelumnya; mati di langkah 1. */}
            {/* type: Bukan tombol kirim. */}
            {/* onClick: Klik mundur satu langkah. */}
            {/* disabled: Mati di langkah pertama. */}
            {/* className: Kelas tampilan. */}
            <button 
              type="button"
              onClick={() => changeStep(step - 1, 'prev')} 
              disabled={step === 1}
              className="min-h-11 px-5 rounded-xl border-2 border-black/[8%] bg-black/[4%] text-sm hover:bg-black/[7%] transition disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-2"
            >
              {/* Ikon dan teks. */}
              <ChevronLeft className="h-4 w-4" /> Kembali
            </button>
            
            {/* Kelompok tombol kanan. */}
            <div className="flex gap-2">
              {/* Tombol Simpan, hanya sebelum langkah terakhir. */}
              {step < steps.length && (
                // Tombol Simpan: onClick memanggil handleSave; mati selama menyimpan.
                // type: Bukan tombol kirim.
                // onClick: Klik menyimpan tanpa pindah langkah.
                // disabled: Mati selagi menyimpan agar tidak dobel.
                // aria-describedby: Petunjuk untuk pembaca layar.
                // className: Kelas tampilan.
                <button 
                  type="button"
                  onClick={() => { void handleSave(); }} 
                  disabled={saving} 
                  aria-describedby="profile-save-hint"
                  className="min-h-11 px-5 rounded-xl border-2 border-[#0A5BE0]/30 bg-[#0A5BE0]/5 text-[#0A5BE0] text-sm font-semibold inline-flex items-center gap-2 hover:bg-[#0A5BE0]/10 transition disabled:opacity-60"
                >
                  {/* Spinner saat menyimpan, ikon disket saat siap. */}
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  {/* Teks tombol. */}
                  Simpan
                </button>
              )}
              
              {/* Tombol Lanjut bila belum langkah terakhir, selain itu Simpan dan Selesai. */}
              {step < steps.length ? (
                // Tombol Lanjut: onClick pindah ke langkah berikutnya.
                // onClick: Klik maju satu langkah.
                // className: Kelas tampilan.
                <button 
                  onClick={() => changeStep(step + 1, 'next')} 
                  className="min-h-11 px-5 rounded-xl bg-[#0A5BE0] text-white text-sm font-semibold inline-flex items-center gap-2 hover:bg-[#0A5BE0]/90 transition shadow-lg shadow-[#0A5BE0]/20 hover:shadow-[#0A5BE0]/30 hover:-translate-y-0.5 active:translate-y-0"
                >
                  {/* Teks dan ikon. */}
                  Lanjut <ChevronRight className="h-4 w-4" />
                </button>
              // Di langkah terakhir:
              ) : (
                // Tombol Simpan dan Selesai: onClick memanggil handleFinish.
                // type: Bukan tombol kirim.
                // onClick: Klik menyimpan semuanya lalu menyelesaikan.
                // disabled: Mati selagi menyimpan.
                // className: Kelas tampilan.
                <button 
                  type="button"
                  onClick={handleFinish} 
                  disabled={saving}
                  className="min-h-11 px-5 rounded-xl bg-green-700 text-white text-sm font-semibold inline-flex items-center gap-2 hover:bg-green-800 disabled:opacity-60 transition shadow-lg shadow-green-500/20 hover:shadow-green-500/30 hover:-translate-y-0.5 active:translate-y-0"
                >
                  {/* Ikon dan teks tombol. */}
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Simpan &amp; Selesai
                </button>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT: Live Preview + CV untuk dilampirkan + dokumen tambahan (kartu tampil di semua langkah) */}
        {/* Kolom kanan. */}
        <div className="space-y-6">
        {/* Kartu pratinjau CV. */}
        <div className="glass rounded-2xl p-5 md:p-6">
          {/* Baris judul pratinjau. */}
          {/* Kepala panel pratinjau. */}
          <div className="flex items-center justify-between mb-4">
            {/* Kolom judul. */}
            <div>
              {/* Judul panel. */}
              <h2 className="font-semibold">Pratinjau CV</h2>
              {/* Keterangan: pratinjau mengikuti state, jadi berubah saat mengetik. */}
              <p className="text-xs text-muted-foreground">Diperbarui otomatis dari profilmu</p>
            </div>
            {/* Tombol lipat pratinjau (hanya di layar sempit): onClick membalik previewOpen. */}
            {/* type: Bukan tombol kirim. */}
            {/* onClick: Buka tutup pratinjau; (v) => !v membalik nilai sebelumnya. */}
            {/* aria-expanded: Status terbuka untuk pembaca layar. */}
            {/* aria-controls: id bagian yang dikendalikan. */}
            {/* className: Hanya tampil di layar kecil. */}
            <button
              type="button"
              onClick={() => setPreviewOpen((v) => !v)}
              aria-expanded={previewOpen}
              aria-controls="cv-preview-body"
              className="lg:hidden min-h-11 px-3 rounded-full border border-black/[8%] bg-black/[4%] text-xs font-medium text-muted-foreground hover:bg-black/[7%]"
            >
              {/* Teks mengikuti keadaan. */}
              {previewOpen ? "Sembunyikan pratinjau" : "Lihat pratinjau"}
            </button>
          </div>
          
          {/* Isi pratinjau; disembunyikan di layar sempit bila terlipat. */}
          <div id="cv-preview-body" className={previewOpen ? "" : "hidden lg:block"}>
          {/* Kotak pratinjau. */}
          <div className="rounded-xl bg-black/[4%] border-2 border-black/[8%] p-5 text-sm space-y-4 overflow-y-auto max-h-[600px]">
            {/* Header */}
            {/* Kepala pratinjau: inisial, nama, jabatan. */}
            <div className="pb-4 border-b border-black/[8%]">
              {/* Foto inisial dan nama. */}
              <div className="flex items-center gap-3">
                {/* Lingkaran inisial dua huruf pertama nama. */}
                <div className="h-12 w-12 rounded-full bg-[#0A5BE0] text-white grid place-items-center text-lg font-bold">
                  {/* Dua huruf pertama nama, huruf besar. */}
                  {displayName.slice(0, 2).toUpperCase()}
                </div>
                {/* Kolom nama dan jabatan. */}
                <div>
                  {/* Nama tampil. */}
                  <p className="text-base font-bold">{displayName}</p>
                  {/* Jabatan, atau teks cadangan. */}
                  <p className="text-xs text-muted-foreground">{formData.current_title || "Jabatan belum diisi"}</p>
                </div>
              </div>
              {/* Baris kontak. */}
              <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
                {/* Lokasi, hanya bila terisi. */}
                {formData.location && <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" /> {formData.location}</span>}
                {/* Telepon, hanya bila terisi. */}
                {formData.phone && <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" /> {formData.phone}</span>}
                {/* Email, hanya bila terisi. */}
                {formData.email && <span className="inline-flex items-center gap-1"><Mail className="h-3 w-3" /> {formData.email}</span>}
                {/* Tautan LinkedIn, hanya bila terisi. */}
                {formData.linkedin_url && <span className="inline-flex items-center gap-1"><Link2 className="h-3 w-3" /> LinkedIn</span>}
              </div>
            </div>

            {/* Skills */}
            {/* Bagian skill. */}
            <div>
              {/* Judul bagian skill. */}
              <p className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                {/* Ikon dan teks. */}
                <Wrench className="h-3 w-3" /> Skill Utama
              </p>
              {/* Daftar lencana skill. */}
              <div className="mt-2 flex flex-wrap gap-1.5">
                {/* Bila ada skill gambar yang sudah diurutkan, kalau tidak teks kosong. */}
                {userSkills.length > 0 ? sortSkills(userSkills).map(s => (
                  // Satu label per skill.
                  <span key={s.id ?? s.name} className="text-xs px-2.5 py-1 rounded-full bg-[#0A5BE0] text-white font-medium">{s.name}</span>
                // Bila belum ada:
                )) : (
                  // teks kosong.
                  <span className="text-xs text-muted-foreground">Belum ada skill</span>
                )}
              </div>
            </div>

            {/* Work Experience */}
            {/* Bagian pengalaman kerja. */}
            <div>
              {/* Judul pengalaman. */}
              <p className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                {/* Ikon dan teks. */}
                <Briefcase className="h-3 w-3" /> Pengalaman Kerja
              </p>
              {/* Daftar pengalaman. */}
              <div className="mt-2 space-y-3">
                {/* Teks kosong bila belum ada pengalaman. */}
                {workExps.length === 0 && <span className="text-xs text-muted-foreground">Belum ada pengalaman kerja</span>}
                {/* .map menggambar satu pengalaman (diurutkan). */}
                {sortExperiences(workExps).map((exp, i) => (
                  // Satu blok per pengalaman, sudah diurutkan. key memakai id, atau nomor urut bila belum ada.
                  <div key={exp.id ?? i} className={`text-xs transition-all duration-300`}>
                    {/* Jabatan. */}
                    <p className="font-semibold">{exp.role_title}</p>
                    {/* Nama perusahaan dan jenis pekerjaan (dicari labelnya dari daftar). */}
                    <p className="text-muted-foreground">{exp.company_name} · {EMPLOYMENT_TYPES.find((t) => t.value === exp.employment_type)?.label ?? exp.employment_type}</p>
                    {/* Periode. */}
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {/* Bulan mulai sampai selesai, atau "Sekarang". */}
                      {formatMonthYear(exp.start_date)} — {exp.is_current ? "Sekarang" : formatMonthYear(exp.end_date) || "-"}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Education */}
            {/* Bagian pendidikan. */}
            <div>
              {/* Judul pendidikan. */}
              <p className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                {/* Ikon dan teks. */}
                <GraduationCap className="h-3 w-3" /> Pendidikan
              </p>
              {/* Daftar pendidikan. */}
              <div className="mt-2 space-y-2">
                {/* Teks kosong bila belum ada pendidikan. */}
                {educations.length === 0 && <span className="text-xs text-muted-foreground">Belum ada riwayat pendidikan</span>}
                {/* .map menggambar satu pendidikan (diurutkan). */}
                {sortEducation(educations).map((edu, i) => (
                  // Satu blok per pendidikan.
                  <div key={edu.id ?? i} className="text-xs">
                    {/* Nama institusi. */}
                    <p className="font-semibold">{edu.institution}</p>
                    {/* Gelar dan jurusan. */}
                    <p className="text-muted-foreground">{edu.degree} {edu.field_of_study && `· ${edu.field_of_study}`}</p>
                    {/* Tahun dan IPK bila diisi. */}
                    <p className="text-xs text-muted-foreground">{edu.start_year ?? "-"} — {edu.is_current ? "Sekarang" : edu.end_year ?? "-"} {edu.gpa != null && `· IPK ${edu.gpa}/${edu.max_gpa ?? 4}`}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Certifications */}
            {/* Bagian sertifikasi. */}
            <div>
              {/* Judul sertifikasi. */}
              <p className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                {/* Ikon dan teks. */}
                <Award className="h-3 w-3" /> Sertifikasi
              </p>
              {/* Daftar sertifikat. */}
              <div className="mt-2 flex flex-wrap gap-1.5">
                {/* Teks kosong bila belum ada sertifikasi. */}
                {certs.length === 0 && <span className="text-xs text-muted-foreground">Belum ada sertifikasi</span>}
                {/* .map menggambar satu sertifikasi. */}
                {certs.map((c, i) => (
                  // Satu label per sertifikat.
                  <span key={c.id ?? i} className="text-xs px-2 py-0.5 rounded-md bg-purple-100 text-purple-700 border-2 border-purple-200">
                    {/* Nama sertifikat. */}
                    {c.name}
                  </span>
                ))}
              </div>
            </div>

            {/* Achievements */}
            {/* Bagian penghargaan. */}
            <div>
              {/* Judul penghargaan. */}
              <p className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                {/* Ikon dan teks. */}
                <Trophy className="h-3 w-3" /> Penghargaan dan Publikasi
              </p>
              {/* Daftar penghargaan. */}
              <div className="mt-2 space-y-2">
                {/* Teks kosong bila belum ada penghargaan. */}
                {achievements.length === 0 && <span className="text-xs text-muted-foreground">Belum ada penghargaan atau publikasi</span>}
                {/* .map menggambar satu penghargaan (diurutkan). */}
                {sortAchievements(achievements).map((a, i) => {
                  // meta dan description dari achievementDetails.
                  // Susun baris keterangan (jenis, tanggal) dan deskripsi.
                  const { meta, description } = achievementDetails(a);
                  // Kembalikan satu blok.
                  return (
                    // key unik.
                    <div key={a.id ?? i} className="text-xs">
                      {/* Judul penghargaan. */}
                      <p className="font-semibold">{a.title}</p>
                      {/* Keterangan. */}
                      <p className="text-muted-foreground">{meta}</p>
                      {/* Deskripsi bila ada. */}
                      {description && <p className="mt-0.5 text-muted-foreground leading-relaxed whitespace-pre-line">{description}</p>}
                    </div>
                  );
                })}
              </div>
            </div>

          </div>
          </div>
        </div>
        {/* Kartu dokumen tambahan, hanya bila ada pengguna. */}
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
  // resume: CV yang tersimpan (null = belum ada).
  const [resume, setResume] = useState<ResumeRef | null>(null);
  // busy: pekerjaan yang sedang berjalan (load, upload, view, remove, atau kosong).
  const [busy, setBusy] = useState<ResumeBusy>("load");
  // error: pesan galat kartu.
  const [error, setError] = useState("");
  // Catatan netral (bukan galat) sesudah unggah: mis. berkas DOC tersimpan tetapi tidak dibaca otomatis.
  const [note, setNote] = useState("");
  // aiConsent: persetujuan mengirim CV ke layanan AI untuk impor.
  const [aiConsent, setAiConsent] = useState(false);
  // loadFailed: true bila CV gagal dimuat.
  const [loadFailed, setLoadFailed] = useState(false);
  // reloadKey: naik untuk memuat ulang CV.
  const [reloadKey, setReloadKey] = useState(0);
  // fileInput: referensi ke input berkas tersembunyi.
  const fileInput = useRef<HTMLInputElement>(null);
  // heading: referensi ke judul kartu (untuk memindahkan fokus).
  const heading = useRef<HTMLHeadingElement>(null);

    // Efek memuat CV saat userId atau reloadKey berubah. `cancelled` mencegah hasil terlambat dipakai bila efek sudah dibersihkan.
  useEffect(() => {
    // cancelled: penanda untuk membuang hasil terlambat.
    let cancelled = false;
    // Tandai memuat.
    setBusy("load");
    // Hapus tanda gagal.
    setLoadFailed(false);
    // Baca CV dari Storage dan profiles.resume_url.
    getResume(userId)
      // Simpan CV bila belum dibatalkan.
      .then((found) => { if (!cancelled) setResume(found); })
      // Bila gagal:
      .catch((err) => {
        // Abaikan bila sudah dibatalkan.
        if (cancelled) return;
        // Tandai gagal.
        setLoadFailed(true);
        // Simpan pesan galat (pesan ResumeError atau pesan ramah umum).
        setError(err instanceof ResumeError ? err.message : describeError(err, "CV belum bisa dimuat. Coba lagi."));
      })
      // Apa pun hasilnya, matikan status sibuk.
      .finally(() => { if (!cancelled) setBusy(""); });
    // Pembersih: tandai dibatalkan.
    // Pembersih: bila komponen ditutup, jawaban yang datang terlambat diabaikan.
    return () => { cancelled = true; };
  // Dependensi [userId, reloadKey]: baca ulang CV bila pengguna berganti atau tombol Muat ulang ditekan.
  }, [userId, reloadKey]);

    // fail : menampilkan pesan galat di kartu dan lewat toast. ResumeError membawa pesan siap pakai; galat lain diterjemahkan.
  // fail: menampilkan galat di kartu dan lewat toast.
  const fail = (err: unknown, fallback: string) => {
    // message: pesan siap pakai dari ResumeError, atau pesan ramah umum.
    const message = err instanceof ResumeError ? err.message : describeError(err, fallback);
    // Simpan di kartu.
    setError(message);
    // Tampilkan toast.
    toast.error(message);
  };

  // Input berkas disembunyikan saat CV sudah ada; fokus dipindah ke judul kartu supaya tidak hilang.
  // focusHeading: memindahkan fokus ke judul kartu sesudah ditunda satu putaran.
  const focusHeading = () => window.setTimeout(() => heading.current?.focus(), 0);

    // onPick : pengguna memilih berkas. `e.target.value = ""` mengosongkan input agar berkas yang sama bisa dipilih lagi. Berkas
    // diunggah; kegagalan SESUDAH tersimpan (membaca isinya) tidak membatalkan unggahan. Pembacaan AI hanya untuk PDF dan hanya bila
    // persetujuan dicentang; selain itu muncul catatan netral.
  const onPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    // file: berkas pertama yang dipilih.
    const file = e.target.files?.[0];
    // Kosongkan input supaya berkas yang sama bisa dipilih lagi.
    e.target.value = "";
    // Tanpa berkas, berhenti.
    if (!file) return;
    // Hapus galat lama.
    setError("");
    // Hapus catatan lama.
    setNote("");
    // Tandai sedang mengunggah.
    setBusy("upload");
    // saved: true setelah unggahan berhasil.
    let saved = false;
    // try: galat unggah ditangkap di catch di bawah.
    try {
      // Unggah ke Storage dan simpan path-nya; hasilnya disimpan ke state.
      setResume(await uploadResume(userId, file));
      // Toast sukses.
      toast.success("CV tersimpan");
      // Pindahkan fokus ke judul.
      focusHeading();
      // Tandai berhasil.
      saved = true;
    // Unggah gagal.
    } catch (err) {
      // Tampilkan galat.
      fail(err, "CV belum terunggah. Coba lagi.");
    // finally: lepaskan status sibuk.
    } finally {
      // Matikan status sibuk.
      setBusy("");
    }
    // CV sudah tersimpan: yang gagal sesudah ini (membaca isinya) tidak membatalkan unggahan. Hanya PDF yang dibaca,
    // dan hanya sekali per unggahan; kartu impor yang memutuskan, menampilkan pratinjau, dan menunggu persetujuan.
    // Bila sudah tersimpan:
    if (saved) {
      // eligible: apakah berkas layak diimpor otomatis (PDF).
      const eligible = cvImportEligibility(file);
      // Bila layak dan pengguna setuju, picu impor.
      if (eligible.eligible && aiConsent) onUploaded?.(file, true);
      // Bila layak tetapi belum setuju, beri catatan.
      else if (eligible.eligible) setNote("CV tersimpan dan tetap bisa dilampirkan. Belum dikirim ke layanan AI. Centang persetujuan lalu unggah ulang jika ingin membuat pratinjau profil otomatis.");
      // Bila tidak layak, tampilkan alasannya.
      else setNote(eligible.message);
      // Reset persetujuan.
      setAiConsent(false);
    }
  };

    // onView : membuka CV di tab baru. Tab dibuka saat klik (sebelum await) supaya Safari tidak memblokirnya sebagai popup; alamatnya
    // diisi sesudah signed URL jadi; `opener = null` memutus akses halaman CV ke tab Applify.
  const onView = async () => {
    // Tanpa CV, tidak ada yang dibuka.
    if (!resume) return;
    // Hapus galat lama.
    setError("");
    // Tandai sedang membuka.
    setBusy("view");
    // Tab dibuka saat klik, sebelum await, supaya Safari tidak memblokirnya sebagai popup. Alamatnya diisi
    // setelah signed URL jadi; opener diputus supaya halaman CV tidak bisa mengakses tab Applify.
    // Buka tab kosong saat klik (sebelum await) supaya tidak diblokir sebagai popup.
    const tab = window.open("", "_blank");
    // Putus hubungan tab dengan halaman Applify.
    // Putuskan hubungan tab baru dengan halaman ini (keamanan).
    if (tab) tab.opener = null;
    // try: galat membuat tautan unduh ditangkap di bawah.
    try {
      // Minta signed URL (alamat sementara) CV.
      const url = await openResume(resume.path);
      // Arahkan tab ke alamat itu.
      if (tab) tab.location.href = url;
      // Kalau tab tidak terbuka, pindah di tab yang sama.
      // Bila tab baru diblokir browser, buka di tab ini.
      else window.location.assign(url);
    // Gagal membuka CV.
    } catch (err) {
      // Tutup tab kosong.
      tab?.close();
      // Tampilkan galat.
      fail(err, "CV belum bisa dibuka. Coba lagi.");
    // finally: lepaskan status sibuk.
    } finally {
      // Matikan status sibuk.
      setBusy("");
    }
  };

    // onRemove : menghapus CV dari Storage dan mengosongkan `resume_url`.
  const onRemove = async () => {
    // Hapus galat lama.
    setError("");
    // Tandai sedang menghapus.
    // Tandai sedang menghapus.
    setBusy("remove");
    // try: galat penghapusan ditangkap.
    try {
      // Hapus CV dari Storage dan kosongkan resume_url.
      await removeResume(userId);
      // Kosongkan state.
      setResume(null);
      // Toast sukses.
      toast.success("CV dihapus");
      // Pindahkan fokus ke judul.
      // Pindahkan fokus ke judul, untuk pengguna papan ketik.
      focusHeading();
    // Hapus gagal.
    } catch (err) {
      // Tampilkan pesannya.
      fail(err, "CV belum terhapus. Coba lagi.");
    // finally:
    } finally {
      // lepaskan status sibuk.
      setBusy("");
    }
  };

    // Turunan tampilan: working (sedang sibuk), kelas tombol, showPicker (tampilkan pemilih berkas hanya bila belum ada CV dan pemuatan tidak gagal).
  // working: true bila ada pekerjaan berjalan (muat, unggah, buka, hapus).
  const working = busy !== "";
  // btnBase: kelas dasar semua tombol kartu.
  const btnBase = "min-h-11 px-4 rounded-lg border-2 text-sm font-medium inline-flex items-center justify-center gap-2 transition disabled:opacity-60 disabled:cursor-not-allowed";
  // actionBtn: kelas tombol aksi (abu-abu).
  const actionBtn = `${btnBase} border-black/[8%] bg-black/[4%] hover:bg-black/[7%]`;
  // showPicker: pemilih berkas tampil hanya bila belum ada CV dan CV tidak gagal dimuat.
  const showPicker = !resume && !loadFailed;
  // spinner: elemen spinner yang dipakai ulang di beberapa tombol.
  const spinner = <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />;

    // STRUKTUR TAMPILAN (JSX di bawah): judul kartu, petunjuk format (PDF, DOC, DOCX, maksimal 5 MB), kotak centang persetujuan AI,
    // pemilih berkas atau (bila ada CV) nama berkas dengan tombol Lihat, Ganti, Hapus, serta pesan galat dan catatan.
  // Gambar kartu CV.
  return (
    // Kartu CV; id resume-section dipakai tautan ke bagian ini.
    <section id="resume-section" aria-labelledby="resume-heading" className="glass rounded-2xl p-5 md:p-6 ring-2 ring-[#0A5BE0]/30">
      {/* Judul kartu; ref dan tabIndex -1 membuatnya bisa diberi fokus lewat kode. */}
      {/* Judul kartu CV. */}
      <h2 id="resume-heading" ref={heading} tabIndex={-1} className="font-semibold flex flex-wrap items-center gap-2 focus:outline-none">
        {/* Ikon klip dan teks. */}
        <Paperclip className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" /> CV untuk Dilampirkan
        {/* Label anjuran mulai dari sini. */}
        <span className="rounded-full bg-[#D2F801] px-2 py-0.5 text-xs font-bold text-[#16150F]">Mulai dari sini</span>
      </h2>
      {/* Petunjuk format berkas. */}
      {/* Petunjuk berkas. */}
      <p id="resume-hint" className="mt-1 text-xs text-muted-foreground">
        {/* Jenis dan ukuran yang diterima. Pemeriksaan serupa ada di kode unggah dan di Storage. */}
        Agen melampirkan berkas ini saat mengisi formulir lamaran. PDF, DOC, atau DOCX, maksimal 5 MB.
      </p>
      {/* Petunjuk impor otomatis dari CV. */}
      <p id="resume-import-hint" className="mt-0.5 text-xs text-muted-foreground" data-testid="resume-import-hint">
        {/* Keterangan soal impor isi CV. */}
        {RESUME_IMPORT_HINT}
      </p>
      {/* Baris persetujuan memakai AI untuk impor. */}
      <div className="mt-3 flex items-start gap-2 text-sm">
        {/* Checkbox persetujuan: checked dari aiConsent; onCheckedChange mengubah state; mati selama bekerja. */}
        {/* id untuk label. */}
        {/* checked: Tercentang sesuai state aiConsent. */}
        {/* onCheckedChange: Mengubah centang menyimpan persetujuan memakai AI untuk membaca CV. */}
        {/* disabled: Mati selagi ada proses. */}
        {/* aria-describedby: Menghubungkan dengan teks persetujuan. */}
        <Checkbox
          id="resume-ai-consent"
          checked={aiConsent}
          onCheckedChange={(checked) => setAiConsent(checked === true)}
          disabled={working}
          aria-describedby="resume-ai-consent-copy"
        />
        {/* Label persetujuan berisi teks persetujuan AI. */}
        {/* Teks persetujuan yang bisa diklik. */}
        <label id="resume-ai-consent-copy" htmlFor="resume-ai-consent" className="cursor-pointer leading-relaxed">
          {/* Persetujuan AI terpisah dari menyimpan berkas. */}
          {AI_CV_CONSENT_TEXT} Persetujuan ini tidak diperlukan untuk menyimpan atau melampirkan berkas.
        </label>
      </div>

      {/* Area berkas; aria-busy memberi tahu pembaca layar saat bekerja. */}
      <div className="mt-4" aria-busy={working}>
        {/* Input berkas: accept dari RESUME_ACCEPT; onChange memanggil onPick; disembunyikan dari tampilan, dipicu lewat label atau tombol. */}
        {/* ref: dipakai tombol Ganti untuk membuka pemilih berkas. */}
        {/* id untuk label. */}
        {/* type: Pemilih berkas. Setara input type="file" di Blade; di sini berkas langsung diunggah ke Supabase Storage. */}
        {/* accept: Jenis berkas yang boleh dipilih. */}
        {/* onChange: Begitu berkas dipilih, onPick mengunggahnya. */}
        {/* disabled: Mati selagi ada proses. */}
        {/* aria-describedby: Petunjuk dan galat untuk pembaca layar. */}
        {/* aria-label: Nama saat mengganti berkas. */}
        {/* className: Disembunyikan secara visual; yang diklik adalah labelnya. */}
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

        {/* Status memuat CV. */}
        {busy === "load" && (
          // Selagi memuat:
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            {/* spinner dan teks. */}
            {spinner} Memuat CV...
          </p>
        )}

        {/* Pemilih berkas hanya bila tidak sedang memuat dan belum ada CV. */}
        {busy !== "load" && showPicker && (
          // Label yang berfungsi sebagai tombol Unggah CV (htmlFor mengarah ke input berkas).
          // htmlFor: Klik label membuka pemilih berkas.
          // className: Kelas tampilan.
          <label
            htmlFor="resume-file"
            className={`${btnBase} w-full sm:w-auto border-[#0A5BE0]/30 bg-[#0A5BE0]/5 text-[#0A5BE0] hover:bg-[#0A5BE0]/10 peer-focus-visible:ring-2 peer-focus-visible:ring-[#0A5BE0] ${working ? "opacity-60 pointer-events-none" : "cursor-pointer"}`}
          >
            {/* Spinner saat mengunggah, ikon unggah bila tidak. */}
            {/* Ikon sesuai keadaan. */}
            {busy === "upload" ? spinner : <Upload className="h-4 w-4" aria-hidden="true" />}
            {/* Teks sesuai keadaan. */}
            {busy === "upload" ? "Mengunggah..." : "Unggah CV"}
          </label>
        )}

        {/* Tampilan CV yang sudah tersimpan. */}
        {busy !== "load" && resume && (
          // Wadah.
          <div className="space-y-3">
            {/* Baris nama berkas. */}
            <p className="flex min-w-0 items-center gap-2 text-sm font-medium">
              {/* Ikon centang. */}
              <FileCheck2 className="h-4 w-4 shrink-0 text-green-700" aria-hidden="true" />
              {/* Nama berkas dari path penyimpanan. */}
              <span className="truncate" title={resumeFileLabel(resume.path)}>{resumeFileLabel(resume.path)}</span>
            </p>
            {/* Baris tombol. */}
            <div className="flex flex-wrap gap-2">
              {/* Tombol Lihat: onClick memanggil onView. */}
              {/* Tombol Lihat: membuka CV. */}
              <button type="button" onClick={onView} disabled={working} className={actionBtn}>
                {/* Ikon dan teks. */}
                {busy === "view" ? spinner : <Eye className="h-4 w-4" aria-hidden="true" />} Lihat
              </button>
              {/* Tombol Ganti: onClick membuka dialog berkas lewat input tersembunyi. */}
              {/* Tombol Ganti: membuka pemilih berkas lewat ref. */}
              <button type="button" onClick={() => fileInput.current?.click()} disabled={working} className={actionBtn}>
                {/* Ikon dan teks. */}
                {busy === "upload" ? spinner : <RefreshCw className="h-4 w-4" aria-hidden="true" />} Ganti
              </button>
              {/* Tombol Hapus: onClick memanggil onRemove. */}
              {/* Tombol Hapus. */}
              <button type="button" onClick={onRemove} disabled={working} className={`${actionBtn} text-red-700`}>
                {/* Ikon dan teks. */}
                {busy === "remove" ? spinner : <Trash2 className="h-4 w-4" aria-hidden="true" />} Hapus
              </button>
            </div>
          </div>
        )}

        {/* Tombol Muat ulang bila CV gagal dimuat. */}
        {busy !== "load" && loadFailed && (
          // Tombol: hapus galat lalu naikkan reloadKey sehingga efek memuat jalan lagi.
          <button type="button" onClick={() => { setError(""); setReloadKey((k) => k + 1); }} className={actionBtn}>
            {/* Ikon dan teks muat ulang. */}
            <RefreshCw className="h-4 w-4" aria-hidden="true" /> Muat ulang
          </button>
        )}
      </div>

      {/* Pesan galat kartu, bila ada. */}
      {error && <p id="resume-error" className="mt-3 text-xs text-red-600" role="alert">{error}</p>}
      {/* Catatan netral sesudah unggah, bila ada dan tidak ada galat. */}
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
  // data isian
  formData: any, 
  // fungsi pengubah data (tipe bawaan setter useState)
  setFormData: React.Dispatch<React.SetStateAction<any>>,
  // galat per kolom
  errors: Record<string, string>,
// Akhir tipe props.
}) {
    // fields : definisi kolom (kunci data, label, placeholder, ikon, tipe input) yang dipakai loop `fields.map` di bawah.
  const fields = [
    // Kolom nama lengkap (wajib).
    { key: 'full_name', label: 'Nama Lengkap', placeholder: 'Contoh: Rizky Aditya', icon: User, type: 'text' },
    // Kolom jabatan (wajib).
    { key: 'current_title', label: TITLE_FIELD_LABEL, placeholder: TITLE_FIELD_PLACEHOLDER, icon: Briefcase, type: 'text' },
    // Kolom lokasi.
    { key: 'location', label: 'Lokasi', placeholder: 'Contoh: Jakarta, Indonesia', icon: MapPin, type: 'text' },
    // Kolom lama pengalaman (angka).
    { key: 'experience_years', label: 'Tahun Pengalaman', placeholder: '', icon: Calendar, type: 'number' },
    // Kolom nomor telepon.
    { key: 'phone', label: 'Nomor Telepon', placeholder: '+62 812-3456-7890', icon: Phone, type: 'text' },
    // Kolom email (hanya baca).
    { key: 'email', label: 'Email', placeholder: 'nama@email.com', icon: Mail, type: 'email' },
    // Kolom tautan LinkedIn.
    { key: 'linkedin_url', label: 'LinkedIn URL', placeholder: 'https://linkedin.com/in/username', icon: Link2, type: 'url' },
    // Kolom tautan portofolio.
    { key: 'portfolio_url', label: 'Portfolio / Website', placeholder: 'https://www.portfolio.com/username', icon: Layers, type: 'url' },
  ];

  // Gambar daftar kolom.
  return (
    // Wadah kolom.
    <div className="space-y-4">
      {/* .map menggambar satu kolom per entri fields. */}
      {fields.map((field, i) => {
        // Icon: komponen ikon kolom.
        const Icon = field.icon;
        // Kembalikan satu kolom.
        return (
          // Wadah kolom; key = nama kunci; style animasi muncul bertahap.
          // key unik per kolom.
          // className: Kelas kelompok.
          // style: Animasi muncul bertahap.
          <div 
            key={field.key}
            className="group"
            style={{ animation: `fadeInUp 0.4s ease-out ${i * 0.05}s both` }}
          >
            {/* Label kolom; htmlFor mengarah ke input. */}
            <label htmlFor={`profile-${field.key}`} className="text-sm font-medium text-foreground flex items-center gap-1.5">
              {/* Ikon dan nama kolom; tanda * untuk kolom wajib. */}
              <Icon className="h-3.5 w-3.5 text-[#0A5BE0]" aria-hidden="true" /> {field.label}{(field.key === 'full_name' || field.key === 'current_title') && <span className="text-red-600" aria-hidden="true"> *</span>}
            </label>
            {/* Input terkontrol: value dari formData; onChange memperbarui formData (angka diurai dengan parseInt); email hanya baca. */}
            {/* id untuk label. */}
            {/* inputMode: Jenis papan ketik di ponsel sesuai kolom. */}
            {/* aria-required: Nama dan jabatan wajib. */}
            {/* aria-describedby: Menghubungkan galat atau petunjuk dengan kotak. */}
            {/* type: Jenis input dari daftar fields. */}
            {/* value: Isi kotak dari state; angka 0 tetap ditampilkan. */}
            {/* onChange: Tiap ketikan dijalankan fungsi ini. Satu fungsi melayani semua kolom. */}
            {/* placeholder: Teks contoh. */}
            {/* readOnly: Email tidak bisa diubah karena dipakai untuk login. */}
            {/* aria-invalid: !! mengubah teks galat menjadi true atau false. */}
            {/* className: Kelas tampilan. */}
            <input 
              id={`profile-${field.key}`}
              inputMode={field.type === 'number' ? 'numeric' : field.type === 'url' ? 'url' : field.type === 'email' ? 'email' : field.key === 'phone' ? 'tel' : undefined}
              aria-required={field.key === 'full_name' || field.key === 'current_title' ? true : undefined}
              aria-describedby={errors[field.key] ? `profile-${field.key}-error` : field.key === 'email' ? 'profile-email-hint' : field.key === 'portfolio_url' ? 'profile-portfolio-hint' : field.key === 'current_title' ? 'profile-title-hint' : undefined}
              type={field.type}
              value={field.type === 'number' ? (formData[field.key] ?? '') : (formData[field.key] || '')}
              onChange={(e) => {
                // value: angka untuk kolom number (0 bila bukan angka), teks untuk lainnya.
                const value = field.type === 'number' ? parseInt(e.target.value) || 0 : e.target.value;
                // Perbarui formData: salin yang lama, timpa satu kolom.
                // `[field.key]: value` mengisi kolom yang namanya ada di variabel; `...prev` menjaga kolom lain. Setara $form[$key] = $value di PHP. Kalau `...prev` dihapus, kolom lain hilang setiap mengetik.
                setFormData((prev: any) => ({ ...prev, [field.key]: value }));
              }}
              placeholder={field.placeholder}
              readOnly={field.key === 'email'}
              aria-invalid={!!errors[field.key]}
              className="mt-1.5 w-full h-12 rounded-lg bg-black/[4%] border-2 border-black/[8%] px-4 text-base md:text-sm focus:border-[#0A5BE0]/40 focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/10 transition-all duration-200 hover:border-black/[12%] aria-[invalid=true]:border-red-400 read-only:opacity-70 read-only:cursor-not-allowed"
            />
            {/* Petunjuk kolom jabatan. */}
            {field.key === 'current_title' && <p id="profile-title-hint" className="mt-1 text-xs text-muted-foreground">{TITLE_FIELD_HINT}</p>}
            {/* Catatan kolom email. */}
            {field.key === 'email' && <p id="profile-email-hint" className="mt-1 text-xs text-muted-foreground">Email akun login; tidak diubah dari halaman ini.</p>}
            {/* Catatan kolom portofolio. */}
            {field.key === 'portfolio_url' && <p id="profile-portfolio-hint" className="mt-1 text-xs text-muted-foreground">Opsional. Diisikan agen bila formulir lowongan menanyakan situs portofolio. Berkas portofolio diunggah di kartu Dokumen tambahan.</p>}
            {/* Pesan galat kolom, bila ada. */}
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
  // nilai preferensi
  preferences: PreferencesForm,
  // pengubahnya
  setPreferences: React.Dispatch<React.SetStateAction<PreferencesForm>>,
  // galat per kolom
  errors: PreferencesErrors,
  // pelapor galat gaji
  onSalaryError: (key: "desired_salary" | "current_ctc", message: string) => void,
  // keadaan pemuatan
  state: "loading" | "ready" | "failed",
  // pesan galat
  loadError: string,
  // aksi coba lagi
  onRetry: () => void,
// Akhir tipe props.
}) {
    // salaryDrafts : teks yang sedang diketik pengguna untuk dua kolom gaji (mis. "40.000.000"). Disimpan sebagai TEKS terpisah dari angka
    // di `preferences`, karena teks berformat harus diurai (parseIndonesianSalary) dan bisa salah ketik sementara.
  const [salaryDrafts, setSalaryDrafts] = useState({
    // desired_salary: teks awal dari angka gaji yang diharapkan.
    desired_salary: numberToText(preferences.desired_salary),
    // current_ctc: teks awal dari angka gaji saat ini.
    current_ctc: numberToText(preferences.current_ctc),
  });
    // salaryDirty : penanda kolom gaji mana yang sedang diedit pengguna (ref, tidak memicu gambar ulang), agar sinkronisasi dari luar tidak menimpa ketikan.
  const salaryDirty = useRef({ desired_salary: false, current_ctc: false });
    // Efek: bila nilai angka berubah dari luar (mis. selesai dimuat), perbarui teks kolom, kecuali kolom yang sedang diketik.
  useEffect(() => {
    // Perbarui teks kolom gaji dari angka di luar.
    setSalaryDrafts((current) => ({
      // Kolom gaji diharapkan: biarkan ketikan pengguna bila sedang diedit, selain itu tampilkan angka dari preferences.
      desired_salary: salaryDirty.current.desired_salary ? current.desired_salary : numberToText(preferences.desired_salary),
      // Kolom gaji sekarang: aturan yang sama.
      // Hal yang sama untuk gaji sekarang.
      current_ctc: salaryDirty.current.current_ctc ? current.current_ctc : numberToText(preferences.current_ctc),
    }));
  // Dependensi: bila nilai gaji dari server berubah, perbarui teks di kotak, kecuali yang sedang diketik pengguna.
  }, [preferences.desired_salary, preferences.current_ctc]);
    // Selama preferensi dimuat tampil spinner; bila gagal dimuat tampil ErrorState dan preferensi tidak ikut disimpan.
  if (state === "loading") {
    // Selagi memuat:
    return (
      // kotak status.
      <div className="flex items-center justify-center gap-3 py-10 text-muted-foreground" role="status" aria-live="polite">
        {/* Spinner dan teks. */}
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Memuat preferensimu...
      </div>
    );
  }
  // Bila preferensi gagal dimuat: tampilkan galat dan tombol coba lagi.
  if (state === "failed") {
    // Gagal memuat: kotak galat; preferensi sengaja tidak disimpan supaya data lama tidak tertimpa kosong.
    return <ErrorState title="Preferensi belum bisa dimuat" message={`${loadError} Preferensi tidak akan ikut disimpan sampai berhasil dimuat, supaya isi lamamu tidak tertimpa kosong.`} onRetry={onRetry} />;
  }

    // numberFields : definisi tiga kolom angka (gaji diharapkan, gaji saat ini, masa pemberitahuan).
  const numberFields: Array<{ key: "desired_salary" | "current_ctc" | "notice_period"; label: string; hint: string; icon: any; prefix: string; step: number }> = [
    // Kolom gaji yang diharapkan.
    { key: 'desired_salary', label: 'Gaji yang diharapkan', hint: 'Dalam rupiah. Angka ini dipakai apa adanya saat agen mengisi kolom gaji di formulir, jadi tulis sesuai yang biasa diminta (misalnya per bulan).', icon: DollarSign, prefix: 'Rp ', step: 500000 },
    // Kolom gaji saat ini.
    { key: 'current_ctc', label: 'Gaji saat ini', hint: 'Boleh dikosongkan. Dipakai bila formulir menanyakannya.', icon: DollarSign, prefix: 'Rp ', step: 500000 },
    // Kolom masa pemberitahuan (hari).
    { key: 'notice_period', label: 'Masa pemberitahuan (hari)', hint: 'Berapa hari kamu perlu memberi tahu tempat kerja sekarang sebelum pindah. Isi 0 bila bisa langsung.', icon: Clock, prefix: '', step: 1 },
  ];
    // chip : kelas gaya tombol pilihan (aktif biru, tidak aktif abu).
  const chip = (active: boolean) =>
    // Fungsi kecil pembuat kelas tombol pilihan.
    `min-h-11 px-4 rounded-lg text-sm font-medium border-2 transition-all duration-200 ${
      // Biru bila aktif, abu-abu bila tidak.
      active ? 'border-[#0A5BE0] bg-[#0A5BE0] text-white shadow-md' : 'border-black/[8%] bg-black/[4%] text-muted-foreground hover:border-black/[16%]'
    // Akhir template string.
    }`;

  // Gambar langkah preferensi.
  return (
    // Wadah langkah preferensi.
    <div className="space-y-5">
      {/* Catatan bahwa preferensi disimpan di Pengaturan Agen. */}
      <p className="text-sm text-muted-foreground bg-black/[3%] border-2 border-black/[6%] rounded-lg p-3 leading-relaxed">
        {/* Preferensi disimpan di tabel pengaturan agen yang sama. */}
        Preferensi ini disimpan di Pengaturan Agen, jadi perubahan di sini dan di sana saling terlihat.
      </p>
      {/* Wadah tiga kolom angka. */}
      <div className="space-y-4">
        {/* .map menggambar satu kolom per entri numberFields. */}
        {numberFields.map((field, i) => {
          // Icon: komponen ikon kolom.
          const Icon = field.icon;
          // id: id input unik per kolom.
          const id = `pref-${field.key}`;
          // Kembalikan satu kolom.
          return (
            // Wadah kolom; style animasi muncul bertahap.
            <div key={field.key} style={{ animation: `fadeInUp 0.4s ease-out ${i * 0.08}s both` }}>
              {/* Label kolom. */}
              {/* Label kolom. */}
              <label htmlFor={id} className="text-sm font-medium text-foreground flex items-center gap-1.5">
                {/* Ikon dan nama kolom. */}
                <Icon className="h-3.5 w-3.5 text-[#0A5BE0]" aria-hidden="true" /> {field.label}
              </label>
              {/* Pembungkus input dengan awalan. */}
              <div className="mt-1.5 relative">
                {/* Awalan "Rp " bila ada. */}
                {field.prefix && (
                  // Awalan seperti Rp di dalam kotak.
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-sm text-muted-foreground" aria-hidden="true">{field.prefix}</span>
                )}
                {/* Dua kolom gaji memakai input teks; kolom lain input angka. */}
                {field.key === "desired_salary" || field.key === "current_ctc" ? (
                  // Input gaji (teks berformat Indonesia).
                  // id untuk label.
                  // type: Jenis teks supaya bisa mengetik "6,5 jt".
                  // inputMode: Papan angka di ponsel.
                  // value: Isi dari draf teks, bukan langsung dari angka.
                  // placeholder: Teks contoh.
                  // onChange: Tiap ketikan:
                  // onBlur: Saat kursor keluar dari kotak (blur), teks dirapikan menjadi angka.
                  // aria-invalid: Menandai isian salah.
                  // aria-describedby: Petunjuk untuk pembaca layar.
                  // className: Kelas tampilan.
                  <input
                    id={id}
                    type="text"
                    inputMode="decimal"
                    value={salaryDrafts[field.key]}
                    placeholder="Contoh: 5.000.000 atau 6,5 jt"
                    onChange={(e) => {
                      // raw: teks yang diketik.
                      const raw = e.target.value;
                      // key: kolom gaji yang sedang diedit.
                      const key = field.key as "desired_salary" | "current_ctc";
                      // parsed: angka hasil parseIndonesianSalary, 0 bila kosong, null bila tidak dikenali.
                      const parsed = raw.trim() ? parseIndonesianSalary(raw) : 0;
                      // Tandai kolom sedang diedit.
                      salaryDirty.current[key] = true;
                      // Simpan ketikan apa adanya.
                      setSalaryDrafts((current) => ({ ...current, [key]: raw }));
                      // Bila ada isi tetapi format tidak dikenali: kirim galat ke induk.
                      if (raw.trim() && parsed === null) onSalaryError(key, "Format gaji belum dikenali. Contoh: 5.000.000 atau 6,5 jt.");
                      else {
                        // Selain itu hapus galat.
                        onSalaryError(key, "");
                        // Simpan angka ke preferences (0 bila null).
                        setPreferences((current) => ({ ...current, [key]: parsed ?? 0 }));
                      }
                    }}
                    onBlur={() => {
                      // key: kolom gaji yang kehilangan fokus.
                      const key = field.key as "desired_salary" | "current_ctc";
                      // raw: teks di kolom.
                      const raw = salaryDrafts[key];
                      // parsed: angka dari teks.
                      const parsed = raw.trim() ? parseIndonesianSalary(raw) : 0;
                      // Bila format salah, biarkan ketikan dan galatnya.
                      if (raw.trim() && parsed === null) return;
                      // value: angka akhir.
                      const value = parsed ?? 0;
                      // Tandai tidak sedang diedit.
                      salaryDirty.current[key] = false;
                      // Ganti teks dengan angka polos.
                      setSalaryDrafts((current) => ({ ...current, [key]: value ? String(value) : "" }));
                      // Simpan angka ke preferences.
                      setPreferences((current) => ({ ...current, [key]: value }));
                      // Hapus galat gaji.
                      onSalaryError(key, "");
                    }}
                    aria-invalid={!!errors[field.key]}
                    aria-describedby={`${id}-hint`}
                    className={`w-full h-12 rounded-lg bg-black/[4%] border-2 border-black/[8%] text-base md:text-sm focus:border-[#0A5BE0]/40 focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/10 transition-all aria-[invalid=true]:border-red-400 ${field.prefix ? 'pl-10' : 'pl-4'} pr-4`}
                  />
                // Selain gaji: kolom masa pemberitahuan.
                ) : (
                  // Input angka masa pemberitahuan.
                  // id.
                  // type: Jenis angka.
                  // inputMode: Papan angka.
                  // value: STATUS UAT-051: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-03 oleh Claude (Dealls PT Artra Intra Teknologi, persetujuan cac42502 terkirim, bukti vault 51) | BEKU: jangan ubah Kolom ini hanya masa pemberitahuan: kosong = null (belum diisi), 0 tetap 0 (bisa langsung) dan tampil "0". `??` menampilkan kosong bila nilainya null.
                  // placeholder: Teks contoh.
                  // onChange: Tiap perubahan:
                  // min: Tidak boleh negatif.
                  // step: Besar lompatan tombol panah.
                  // aria-invalid: Menandai isian salah.
                  // aria-describedby: Petunjuk.
                  // className: Kelas tampilan.
                  <input
                    id={id}
                    type="number"
                    inputMode="numeric"
                    value={preferences.notice_period ?? ''}
                    placeholder="Kosongkan bila tidak ingin diisi"
                    onChange={(e) => {
                      // raw: teks yang diketik, dipangkas.
                      const raw = e.target.value.trim();
                      // Kosong menjadi null; selain itu bilangan bulat minimal 0.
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
              {/* Petunjuk kolom. */}
              <p id={`${id}-hint`} className="mt-1 text-xs text-muted-foreground">{field.hint}</p>
              {/* Pesan galat kolom, bila ada. */}
              {errors[field.key] && <p className="mt-1 text-xs text-red-600" role="alert">{errors[field.key]}</p>}
            </div>
          );
        })}
      </div>

      {/* "Tipe pekerjaan" tidak ditampilkan: nilainya tersimpan (job_type_filter) tetapi belum ada pencarian yang menyaringnya. */}

      {/* Model kerja: menyaring hasil pencarian, jadi tidak ada pilihan bawaan */}
      {/* Kelompok pilihan model kerja. */}
      <fieldset style={{ animation: `fadeInUp 0.4s ease-out 0.32s both` }}>
        {/* Judul kelompok pilihan model kerja. */}
        <legend className="text-sm font-medium text-foreground flex items-center gap-1.5">
          {/* Ikon dan teks. */}
          <MapPin className="h-3.5 w-3.5 text-[#0A5BE0]" aria-hidden="true" /> Model kerja
        </legend>
        {/* Deretan tombol pilihan. */}
        <div className="mt-2 flex flex-wrap gap-2">
          {/* .map menggambar satu tombol per pilihan. */}
          {WORK_TYPE_OPTIONS.map((o) => {
            // active: pilihan ini sedang dipilih.
            const active = preferences.work_types.includes(o.value);
            // Kembalikan satu tombol.
            return (
              // Tombol pilihan: aria-pressed menandai aktif; onClick menambah atau membuang nilai dari work_types.
              // onClick: Klik menambah atau membuang pilihan dari daftar (toggle). Setara checkbox name="work_types[]" di Blade.
              // className: Gaya sesuai terpilih atau tidak.
              <button key={o.value} type="button" aria-pressed={active}
                onClick={() => setPreferences({ ...preferences, work_types: toggleInList(preferences.work_types, o.value) })}
                className={chip(active)}>{o.label}</button>
            );
          })}
        </div>
        {/* Dampak pilihan pada pencarian agen. */}
        <p className="mt-1.5 text-xs text-muted-foreground">Bila ada yang dipilih, hasil pencarian agen hanya menampilkan lowongan dengan model kerja itu. Tanpa pilihan, semua model kerja ditampilkan.</p>
      </fieldset>

      {/* Lokasi */}
      {/* Kolom lokasi pencarian. */}
      <div style={{ animation: `fadeInUp 0.4s ease-out 0.4s both` }}>
        {/* Label kolom. */}
        <label htmlFor="pref-search_location" className="text-sm font-medium text-foreground flex items-center gap-1.5">
          {/* Ikon dan label lokasi. */}
          <MapPin className="h-3.5 w-3.5 text-[#0A5BE0]" aria-hidden="true" /> Lokasi pencarian
        </label>
        {/* Input terkontrol: value dari preferences.search_location; onChange memperbarui. */}
        {/* id untuk label. */}
        {/* value: Isi dari state. */}
        {/* onChange: Simpan ketikan. */}
        {/* placeholder: Teks contoh. */}
        {/* aria-invalid: Menandai isian salah. */}
        {/* className: Kelas tampilan. */}
        <input
          id="pref-search_location"
          value={preferences.search_location}
          onChange={(e) => setPreferences({ ...preferences, search_location: e.target.value })}
          placeholder="Contoh: Yogyakarta, Jakarta, atau Remote"
          aria-invalid={!!errors.search_location}
          className="mt-1.5 w-full h-12 rounded-lg bg-black/[4%] border-2 border-black/[8%] px-4 text-base md:text-sm focus:border-[#0A5BE0]/40 focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/10 transition-all aria-[invalid=true]:border-red-400"
        />
        {/* Pesan galat lokasi, bila ada. */}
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
  // Bila profil belum lengkap tampilkan kotak kuning.
  if (finishedKind({ missing }) === "incomplete") {
    // Kembalikan kotak belum lengkap.
    return (
      // Kotak kuning; role status untuk pembaca layar.
      <section aria-labelledby="finished-heading" role="status" data-testid="profile-finished-incomplete" className="mb-5 rounded-xl border-2 border-amber-300 bg-amber-50 p-4">
        {/* Judul kotak. */}
        <h3 id="finished-heading" className="flex items-center gap-2 text-base font-bold text-amber-900">
          {/* Judul bila profil belum lengkap. */}
          <AlertCircle className="h-5 w-5" aria-hidden="true" /> {FINISHED_INCOMPLETE_HEADING}
        </h3>
        {/* Kalimat penjelas. */}
        <p className="mt-1 text-sm text-amber-900">{FINISHED_INCOMPLETE_LEAD}</p>
        {/* Daftar kekurangan. */}
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-amber-900">
          {/* .map menggambar satu butir per kekurangan. */}
          {missing.map((m) => <li key={m}>{m}</li>)}
        </ul>
        {/* Tombol perbaiki: onClick memanggil onFix (kembali ke langkah 1). */}
        {/* type: Bukan tombol kirim. */}
        {/* onClick: Kembali ke langkah yang perlu dilengkapi. */}
        {/* className: Kelas tampilan. */}
        <button
          type="button"
          onClick={onFix}
          className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0A5BE0] px-5 text-sm font-semibold text-white hover:bg-[#0256d3] transition"
        >
          {/* Teks tombol. */}
          {FINISHED_INCOMPLETE_ACTION} <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </section>
    );
  }
  // Profil lengkap: kembalikan kotak hijau.
  return (
    // Kotak hijau; role status untuk pembaca layar.
    <section aria-labelledby="finished-heading" role="status" data-testid="profile-finished-complete" className="mb-5 rounded-xl border-2 border-green-300 bg-green-50 p-4">
      {/* Judul kotak. */}
      <h3 id="finished-heading" className="flex items-center gap-2 text-base font-bold text-green-900">
        {/* Judul bila profil sudah lengkap. */}
        <CheckCircle2 className="h-5 w-5" aria-hidden="true" /> {FINISHED_COMPLETE_HEADING}
      </h3>
      {/* Kalimat langkah berikutnya. */}
      <p className="mt-1 text-sm text-green-900">Langkah berikutnya: cari lowongan yang cocok, lalu minta AI menyiapkan draf lamarannya.</p>
      {/* Baris tautan. */}
      <div className="mt-3 flex flex-wrap gap-2">
        {/* Tautan ke /jobs. */}
        <Link to="/jobs" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0A5BE0] px-5 text-sm font-semibold text-white hover:bg-[#0256d3] transition">
          {/* Tautan ke Lowongan. */}
          Cari lowongan <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Link>
        {/* Tautan ke /dashboard. */}
        <Link to="/dashboard" className="inline-flex min-h-11 items-center rounded-xl border-2 border-green-700/30 px-5 text-sm font-semibold text-green-900 hover:bg-green-100 transition">
          {/* Tautan ke Beranda. */}
          Ke Beranda
        </Link>
      </div>
    </section>
  );
}

// Step5Review (di bawah): ringkasan hanya-baca profil dasar, pengalaman, pendidikan, skill, dan preferensi untuk diperiksa sebelum Simpan dan Selesai.
function Step5Review({ formData, workExps, educations, userSkills, preferences }: any) {
  // Gambar ringkasan.
  return (
    // Isi langkah tinjauan.
    <div className="space-y-5">
      {/* Profile Summary */}
      {/* Kotak ringkasan profil dasar. */}
      {/* className: Kartu identitas. */}
      {/* style: Animasi muncul. */}
      <div 
        className="rounded-xl bg-[#0A5BE0]/5 border-2 border-[#0A5BE0]/20 p-4"
        style={{ animation: `fadeInUp 0.4s ease-out 0s both` }}
      >
        {/* Baris inisial dan nama. */}
        <div className="flex items-center gap-3">
          {/* Lingkaran inisial. */}
          <div className="h-10 w-10 rounded-full bg-[#0A5BE0] text-white grid place-items-center text-sm font-bold">
            {/* Inisial nama; U bila nama kosong. */}
            {formData.full_name?.slice(0, 2)?.toUpperCase() || 'U'}
          </div>
          {/* Kolom nama. */}
          <div>
            {/* Nama lengkap, atau teks cadangan. */}
            <p className="text-sm font-bold">{formData.full_name || "Nama belum diisi"}</p>
            {/* Jabatan dan lama pengalaman. */}
            <p className="text-xs text-muted-foreground">{formData.current_title || "Jabatan belum diisi"} · {formData.experience_years} tahun pengalaman</p>
          </div>
        </div>
      </div>

      {/* Quick Stats */}
      {/* Tiga kotak statistik. */}
      <div className="grid grid-cols-3 gap-3">
        {/* Larik tiga statistik; .map menggambar satu kotak per statistik. */}
        {[
          // Statistik pengalaman.
          { label: 'Pengalaman', value: workExps.length, icon: Briefcase, color: 'text-teal-600', bg: 'bg-teal-50' },
          // Statistik pendidikan.
          { label: 'Pendidikan', value: educations.length, icon: GraduationCap, color: 'text-amber-600', bg: 'bg-amber-50' },
          // Statistik skill.
          { label: 'Skills', value: userSkills.length, icon: Wrench, color: 'text-[#0A5BE0]', bg: 'bg-blue-50' },
        // map menggambar satu kotak angka per statistik.
        ].map((stat, i) => {
          // Icon: komponen ikon statistik.
          const Icon = stat.icon;
          // Kembalikan satu kotak.
          return (
            // Kotak statistik; style animasi muncul bertahap.
            // key unik.
            // className: Kelas tampilan.
            // style: Animasi bertahap.
            <div 
              key={stat.label}
              className={`rounded-xl ${stat.bg} border-2 border-black/[6%] p-3 text-center transition-all duration-300 hover:scale-105 hover:shadow-sm`}
              style={{ animation: `fadeInUp 0.4s ease-out ${0.1 + i * 0.1}s both` }}
            >
              {/* Ikon statistik. */}
              <Icon className={`h-5 w-5 mx-auto ${stat.color} mb-1`} />
              {/* Angka. */}
              <p className="text-lg font-bold tabular-nums">{stat.value}</p>
              {/* Nama statistik. */}
              <p className="text-xs text-muted-foreground">{stat.label}</p>
            </div>
          );
        })}
      </div>

      {/* Preferences Summary */}
      {/* Kotak ringkasan preferensi. */}
      {/* className: Kartu ringkasan preferensi. */}
      {/* style: Animasi. */}
      <div 
        className="rounded-xl border-2 border-black/[8%] bg-black/[2%] p-4 space-y-2"
        style={{ animation: `fadeInUp 0.4s ease-out 0.4s both` }}
      >
        {/* Judul kotak. */}
        <h3 className="text-sm font-semibold flex items-center gap-2">
          {/* Judul kartu. */}
          <Target className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" /> Preferensi
        </h3>
        {/* Tiga butir preferensi. */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
          {/* Butir gaji harapan. */}
          <div className="flex items-center gap-2">
            {/* Ikon gaji. */}
            <DollarSign className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            {/* Label gaji. */}
            <span className="text-muted-foreground">Gaji harapan:</span>
            {/* Gaji diformat rupiah (toLocaleString id-ID), atau "-". */}
            <span className="font-medium">{preferences.desired_salary > 0 ? `Rp ${preferences.desired_salary.toLocaleString("id-ID")}` : "-"}</span>
          </div>
          {/* Butir model kerja. */}
          <div className="flex items-center gap-2">
            {/* Ikon lokasi. */}
            <MapPin className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            {/* Label model kerja. */}
            <span className="text-muted-foreground">Model:</span>
            {/* Daftar label model kerja yang dipilih, atau "Semua". */}
            <span className="font-medium">{preferences.work_types.length ? preferences.work_types.map((v: string) => WORK_TYPE_OPTIONS.find((o) => o.value === v)?.label ?? v).join(", ") : "Semua"}</span>
          </div>
          {/* Butir masa pemberitahuan. */}
          <div className="flex items-center gap-2">
            {/* Ikon jam. */}
            <Clock className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            {/* Label masa pemberitahuan. */}
            <span className="text-muted-foreground">Pemberitahuan:</span>
            {/* "-" bila kosong, "Bisa langsung" bila 0, selain itu jumlah hari. */}
            <span className="font-medium">{preferences.notice_period === null ? "-" : preferences.notice_period === 0 ? "Bisa langsung" : `${preferences.notice_period} hari`}</span>
          </div>
        </div>
      </div>

      {/* Completion Message: ready only when the data the draft prompt always uses is present */}
      {/* Fungsi yang langsung dipanggil (IIFE) supaya bisa menghitung variabel lokal sebelum JSX. */}
      {(() => {
        // gaps: kekurangan dan saran profil.
        const gaps = profileGaps({
          // nama
          full_name: formData.full_name,
          // jabatan
          current_title: formData.current_title,
          // jumlah skill
          skills: userSkills.length,
          // jumlah pengalaman
          experiences: workExps.length,
          // jumlah pendidikan
          education: educations.length,
        });
        // ready: true bila tidak ada yang kurang.
        const ready = gaps.missing.length === 0;
        // Kembalikan kotak pesan penutup.
        return (
          // Kotak pesan; hijau bila siap, kuning bila belum.
          // className: Hijau bila siap, kuning bila masih kurang.
          // style: Animasi.
          <div
            className={`rounded-xl border-2 p-4 ${ready ? "bg-green-50 border-green-200 text-center" : "bg-amber-50 border-amber-200"}`}
            style={{ animation: `fadeInUp 0.5s ease-out 0.6s both` }}
          >
            {/* Ikon centang hanya bila siap. */}
            {ready && (
              // Lingkaran ikon sukses.
              <div className="h-12 w-12 rounded-full bg-green-100 text-green-600 grid place-items-center mx-auto mb-2">
                {/* Ikon centang. */}
                <CheckCircle2 className="h-6 w-6" />
              </div>
            )}
            {/* Judul pesan. */}
            <p className={`text-sm font-semibold ${ready ? "text-green-800" : "text-amber-800"}`}>{ready ? "Profil siap dipakai" : "Lengkapi dulu"}</p>
            {/* Daftar kekurangan, hanya bila ada. */}
            {gaps.missing.length > 0 && (
              // Daftar kekurangan.
              <ul className="mt-1 space-y-0.5 text-xs text-amber-800 list-disc pl-4">
                {/* Satu butir per kekurangan. */}
                {gaps.missing.map((m) => <li key={m}>{m}</li>)}
              </ul>
            )}
            {/* Daftar saran, hanya bila ada. */}
            {gaps.tips.length > 0 && (
              // Daftar saran.
              <ul className={`mt-2 space-y-0.5 text-xs list-disc pl-4 ${ready ? "text-green-700 text-left" : "text-muted-foreground"}`}>
                {/* Satu butir per saran. */}
                {gaps.tips.map((t) => <li key={t}>{t}</li>)}
              </ul>
            )}
            {/* Catatan apa yang dipakai draf lamaran dari profil. */}
            <p className={`text-xs mt-2 ${ready ? "text-green-700" : "text-muted-foreground"}`}>
              {/* Menjelaskan data profil apa yang dikirim ke AI saat membuat draf. */}
              Draf lamaran memakai nama, jabatan, lama pengalaman, skill, dan tiga pengalaman kerja terbaru dari profil ini.
            </p>
          </div>
        );
      })()}
    </div>
  );
}

// Ekspor default komponen halaman.
export default ProfilePage;

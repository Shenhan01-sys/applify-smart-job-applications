/**
 * src/routes/waitinglist.tsx : halaman DAFTAR AKSES AWAL (URL: /waitinglist). Formulir dua langkah untuk calon pengguna
 * yang ingin dihubungi saat Applify dibuka untuk lebih banyak orang: langkah 1 data diri (nama, kampus, umur, prodi),
 * langkah 2 tujuan karier (status kerja, pekerjaan incaran, lokasi). Hasilnya disimpan ke tabel `waitinglist`.
 *
 * ROUTING BERBASIS FILE
 * Nama file `waitinglist.tsx` di src/routes otomatis menjadi URL `/waitinglist` (daftar rute dibuat generator ke
 * src/routeTree.gen.ts, mirip routes/web.php Laravel tetapi tanpa ditulis tangan). Halaman ini publik: tidak ada
 * `beforeLoad` yang mewajibkan login.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil dari: beranda (src/routes/index.tsx, tautan "Daftar Tunggu" dan paket Kampus) dan src/routes/subscription.tsx.
 * Memanggil: klien Supabase (`supabase.from("waitinglist").insert(...)`), `useAuth` (src/contexts/AuthContext.tsx,
 * untuk mengisi email dan id bila pengguna sudah login), dan src/lib/waitinglistGuard.ts (penjaga honeypot).
 * Sesudah berhasil pengguna diarahkan ke /login. Datanya dibaca halaman admin src/routes/admin.waitinglist.tsx.
 * Dites oleh tests/gel6FrontendHardening.test.ts dan tests/jobsPage.test.ts (keduanya membaca file ini sebagai teks).
 * Catatan kecocokan yang tercatat di database/schema.sql: policy insert di berkas itu hanya untuk role authenticated,
 * sedangkan halaman ini mengisi `user_id` dengan null bila pengunjung belum login. Apakah pengunjung anonim bisa
 * mendaftar di production bergantung pada policy production, yang tidak seluruhnya ada di repositori.
 *
 * ANALOGI LARAVEL
 * Satu file = view Blade + FormRequest + Controller store(): validasi di klien, lalu `Waitinglist::create($payload)`.
 * Honeypot ~ paket spatie/laravel-honeypot. Jeda kirim 1 menit lewat localStorage ~ throttle sederhana di sisi browser.
 *
 * DAFTAR ISI
 *   - Route, WORK_STATUS_OPTIONS, FormState, INITIAL : rute, pilihan status kerja, bentuk dan nilai awal formulir.
 *   - WaitinglistPage : komponen halaman (validateStep0, onNext, onSubmit).
 *   - SectionHeader, Field : komponen kecil judul bagian dan kolom isian berlabel.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Apa itu honeypot dan apakah cukup melindungi dari bot?
 *   J: Kolom jebakan yang disembunyikan dari manusia; bot yang mengisinya ditolak. Pemeriksaan ini hanya di browser,
 *      jadi tidak menahan bot yang memanggil API langsung. Pagar sebenarnya adalah RLS dan batas panjang kolom di database.
 *   T: Kenapa nilai dipotong dengan `.slice(0, N)` sebelum disimpan?
 *   J: Supaya tidak melebihi batas panjang kolom di database dan tidak ada muatan sangat besar dari kolom bebas.
 *   T: Kenapa ada jeda 60 detik di localStorage?
 *   J: Mencegah pengiriman ganda dari browser yang sama. Ini bukan keamanan sungguhan, karena pengguna bisa menghapus localStorage.
 */

// createFileRoute = membuat rute berbasis file; useNavigate = hook berpindah halaman lewat kode; Link = tautan internal tanpa muat ulang.
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
// useId = membuat id unik yang stabil (untuk menghubungkan label dengan input); useState = variabel yang bila berubah
// menggambar ulang layar; FormEvent = tipe kejadian submit formulir.
import { useId, useState, type FormEvent } from "react";
// Ikon dari pustaka lucide-react.
import {
  Sparkles, ArrowLeft, ArrowRight, CheckCircle2, Loader2, AlertCircle,
  User, GraduationCap, Hash, BookOpen, Briefcase, MapPin, Rocket, ShieldCheck,
} from "lucide-react";
// Klien Supabase bersama (basis data, login, storage).
import { supabase } from "@/lib/supabase";
// useAuth = hook sesi login saat ini (user bisa kosong bila belum login).
import { useAuth } from "@/contexts/AuthContext";
// Penjaga honeypot: nama kolom jebakan dan fungsi yang menilai apakah jebakan terisi.
import { shouldBlockHoneypot, WAITLIST_HONEYPOT_NAME } from "@/lib/waitinglistGuard";
// toast dari pustaka sonner = notifikasi kecil di pojok layar.
import { toast } from "sonner";

// Route : rute `/waitinglist`. `head` mengatur judul tab; `component` = WaitinglistPage. Tanpa beforeLoad, jadi tanpa wajib login.
export const Route = createFileRoute("/waitinglist")({
  head: () => ({ meta: [{ title: "Daftar Akses Awal — Applify" }] }),
  component: WaitinglistPage,
});

// WORK_STATUS_OPTIONS : pilihan status kerja. `as const` membuat tipenya tuple literal read-only (bukan string[] biasa).
const WORK_STATUS_OPTIONS = [
  "Mahasiswa Aktif",
  "Fresh Graduate (< 1 tahun)",
  "Part-time Worker",
  "Full-time Worker",
  "Freelance / Gig",
  "Menganggur",
  "Lainnya",
] as const;

// FormState : bentuk semua isian formulir; semuanya string (umur diubah ke angka saat dikirim).
interface FormState {
  full_name: string;
  university: string;
  age: string;
  major: string;
  work_status: string;
  job_goal: string;
  location_goal: string;
}

// INITIAL : nilai awal formulir (semua kosong).
const INITIAL: FormState = {
  full_name: "",
  university: "",
  age: "",
  major: "",
  work_status: "",
  job_goal: "",
  location_goal: "",
};

/**
 * WaitinglistPage : komponen halaman /waitinglist.
 *
 * Tanpa props. State: `form` (isian), `submitting`, `error`, `step` (0 = data diri, 1 = tujuan karier), `honeypot` (nilai
 * kolom jebakan). Alur: langkah 0 divalidasi lalu `onNext` pindah ke langkah 1; `onSubmit` menjalankan pemeriksaan
 * honeypot, jeda 60 detik, validasi langkah 1, lalu menyimpan ke Supabase.
 * Efek samping : insert ke tabel `waitinglist`, menulis localStorage, toast, berpindah ke /login.
 * Kalau diubah: menghapus pemeriksaan honeypot atau jeda membuat formulir mudah dibanjiri dari satu browser.
 */
function WaitinglistPage() {
    // `user` bisa kosong (pengunjung belum login); dipakai untuk mengisi email dan user_id bila ada.
  const { user } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState<FormState>(INITIAL);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<0 | 1>(0);
    // Honeypot: nilai kolom jebakan tersembunyi. Manusia tidak melihatnya sehingga tetap kosong.
  // Honeypot anti-bot & jeda kirim lokal (47.6 FE-10)
  const [honeypot, setHoneypot] = useState("");

    // update : mengubah satu isian tanpa mengubah yang lain. `keyof FormState` membatasi nama kolom ke yang ada di FormState;
    // `{ ...f, [k]: v }` menyalin objek lama lalu menimpa satu kunci (kunci dihitung dari variabel `k`).
  const update = (k: keyof FormState, v: string) => setForm((f) => ({ ...f, [k]: v }));

    // validateStep0 : memeriksa langkah 1. Mengembalikan pesan galat pertama yang ditemukan, atau null bila lolos
    // (umur harus angka 14 sampai 100).
  const validateStep0 = () => {
    if (!form.full_name.trim()) return "Nama lengkap wajib diisi.";
    if (!form.university.trim()) return "Asal universitas wajib diisi.";
    const ageNum = parseInt(form.age, 10);
    if (!form.age || isNaN(ageNum) || ageNum < 14 || ageNum > 100) return "Umur harus 14–100.";
    if (!form.major.trim()) return "Program studi wajib diisi.";
    return null;
  };

    // onNext : submit langkah 1. `preventDefault` mencegah browser memuat ulang halaman; bila lolos validasi, pindah ke langkah 2 dan gulir ke atas.
  const onNext = (e: FormEvent) => {
    e.preventDefault();
    const err = validateStep0();
    if (err) { setError(err); return; }
    setError(null);
    setStep(1);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

    // onSubmit : submit langkah 2 (menyimpan data). Urutan: cek honeypot, cek jeda 60 detik, validasi tiga isian wajib, susun payload,
    // insert, lalu tindak lanjut sukses atau gagal.
  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
        // Honeypot terisi berarti kemungkinan bot: berhenti tanpa menyimpan apa pun dan tanpa petunjuk alasan sebenarnya.
    if (shouldBlockHoneypot(honeypot)) {
      setError("Permintaan tidak dapat diproses.");
      return;
    }
        // Jeda lokal: waktu kirim terakhir disimpan di localStorage. Blok try/catch kosong karena localStorage bisa tidak tersedia
        // (mode privat atau diblokir); bila gagal dibaca, jeda diabaikan.
    try {
      const lastSent = Number(localStorage.getItem("applify:waitinglist-last-submit") || "0");
      if (Number.isFinite(lastSent) && lastSent > 0 && Date.now() - lastSent < 60_000) {
        setError("Tunggu sekitar satu menit sebelum mengirim ulang formulir akses awal.");
        return;
      }
    } catch {}
    if (!form.work_status) { setError("Pilih status kerja saat ini."); return; }
    if (!form.job_goal.trim()) { setError("Pekerjaan yang kamu incar wajib diisi."); return; }
    if (!form.location_goal.trim()) { setError("Lokasi kerja yang kamu inginkan wajib diisi."); return; }
    setError(null);
    setSubmitting(true);

        // payload : data yang dikirim. Teks dipangkas (`trim`) dan dipotong (`slice`) agar tidak melebihi batas panjang kolom.
        // email dan user_id hanya terisi bila pengunjung login (`?.` dan `??` mengubah kosong menjadi null).
        // user_agent dan referrer = jejak asal pendaftaran; `typeof ... !== "undefined"` mengamankan bila kode dijalankan di luar browser.
    const payload = {
      full_name: form.full_name.trim().slice(0, 120),
      university: form.university.trim().slice(0, 160),
      age: parseInt(form.age, 10),
      major: form.major.trim().slice(0, 120),
      work_status: form.work_status,
      job_goal: form.job_goal.trim().slice(0, 200),
      location_goal: form.location_goal.trim().slice(0, 120),
      email: user?.email ?? null,
      user_id: user?.id ?? null,
      user_agent: typeof navigator !== "undefined" ? navigator.userAgent : null,
      referrer: typeof document !== "undefined" ? document.referrer : null,
    };

        // Padanan SQL: INSERT INTO waitinglist (full_name, university, age, major, work_status, job_goal, location_goal, email, user_id, user_agent, referrer) VALUES (...).
        // Siapa yang boleh menyisipkan ditentukan kebijakan RLS di database, bukan oleh kode ini.
    const { error: dbErr } = await supabase.from("waitinglist").insert(payload);
    setSubmitting(false);

    if (dbErr) {
      setError("Data belum tersimpan. Periksa koneksi lalu coba lagi.");
      toast.error("Pendaftaran belum berhasil. Coba lagi sebentar lagi.");
      return;
    }

        // Catat bahwa pengguna sudah mendaftar dan kapan, untuk jeda berikutnya. try/catch kosong karena localStorage bisa tidak tersedia.
    try {
      localStorage.setItem("applify:waitinglist-joined", "1");
      localStorage.setItem("applify:waitinglist-last-submit", String(Date.now()));
    } catch {}
    toast.success("Terima kasih, kamu sudah terdaftar.");
    navigate({ to: "/login" });
  };

    // progress : persentase untuk bilah kemajuan (50 di langkah 1, 100 di langkah 2).
  const progress = step === 0 ? 50 : 100;

    // STRUKTUR TAMPILAN (JSX di bawah): kepala halaman dengan tautan beranda; judul; bilah kemajuan; satu <form> yang isinya
    // berganti menurut `step`: langkah 0 (empat isian lalu tombol Lanjut) atau langkah 1 (pilihan status kerja berupa radio,
    // dua isian, tombol Kembali dan Daftar). Kolom honeypot disembunyikan dari manusia lewat kelas sr-only dan aria-hidden.
    // Pesan galat tampil di kotak role="alert". Di bawah form ada tautan ke Ketentuan dan Kebijakan Privasi.
  return (
    <div className="min-h-screen bg-[#F4F1E8]">
      <header className="sticky top-0 z-30 backdrop-blur-md bg-[#F4F1E8]/85 border-b border-[color:var(--border)]">
        <div className="max-w-3xl mx-auto px-4 md:px-8 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2">
            <div className="grid h-9 w-9 place-items-center rounded-lg gradient-primary text-white font-bold">A</div>
            <span className="text-lg font-bold">Applify</span>
          </Link>
          <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke beranda
          </Link>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 md:px-8 py-10 md:py-16">
        {/* Hero */}
        <div className="text-center max-w-xl mx-auto">
          <div className="inline-flex items-center gap-2 h-7 px-3 rounded-full bg-[#D2F801] text-[#16150F] text-xs font-bold tracking-wider">
            <Sparkles className="h-3 w-3" aria-hidden="true" /> Akses awal
          </div>
          <h1 className="mt-4 font-display text-3xl md:text-4xl font-extrabold tracking-tight">
            Daftar <span className="text-gradient-primary">akses awal</span> Applify.
          </h1>
          <p className="mt-3 text-muted-foreground">
            Isi formulir singkat ini bila kamu ingin dihubungi saat Applify dibuka untuk lebih banyak pengguna. Hanya dua langkah.
          </p>
        </div>

        {/* Progress bar */}
        <div className="mt-8 mb-6">
          <div className="flex items-center justify-between text-xs text-muted-foreground mb-1.5">
            <span>Langkah {step + 1} dari 2</span>
            <span>{progress}%</span>
          </div>
          <div role="progressbar" aria-label="Kemajuan formulir" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} className="h-1.5 w-full rounded-full bg-black/[8%] overflow-hidden">
            <div
              className="h-full gradient-primary transition-all duration-500"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>

        {/* Form card */}
        <form
          onSubmit={step === 0 ? onNext : onSubmit}
          className="glass rounded-3xl p-6 md:p-8 space-y-5"
        >
          <div className="sr-only" aria-hidden="true">
            <label htmlFor="wl-hp-confirm">Jangan isi kolom ini</label>
            <input
              id="wl-hp-confirm"
              type="text"
              name={WAITLIST_HONEYPOT_NAME}
              tabIndex={-1}
              autoComplete="new-password"
              data-lpignore="true"
              data-1p-ignore="true"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
            />
          </div>
          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-[#C0341A]/30 bg-[#C0341A]/[6%] p-3 text-sm text-[#C0341A]">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {step === 0 && (
            <>
              <SectionHeader
                icon={User}
                title="Biar kenalan dulu"
                subtitle="Supaya kami tahu siapa yang mendaftar."
              />
              <Field
                label="Nama lengkap"
                required
                icon={User}
                value={form.full_name}
                onChange={(v) => update("full_name", v)}
                placeholder="Citra Pratiwi"
              />
              <Field
                label="Asal universitas / kampus"
                required
                icon={GraduationCap}
                value={form.university}
                onChange={(v) => update("university", v)}
                placeholder="Universitas Udayana"
              />
              <div className="grid sm:grid-cols-2 gap-4">
                <Field
                  label="Umur"
                  required
                  type="number"
                  icon={Hash}
                  value={form.age}
                  onChange={(v) => update("age", v)}
                  placeholder="22"
                  min={14}
                  max={100}
                />
                <Field
                  label="Program studi"
                  required
                  icon={BookOpen}
                  value={form.major}
                  onChange={(v) => update("major", v)}
                  placeholder="Teknik Informatika"
                />
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  className="h-11 px-6 rounded-xl gradient-primary text-white font-semibold text-sm hover:opacity-90 transition inline-flex items-center gap-2"
                >
                  Lanjut <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <SectionHeader
                icon={Briefcase}
                title="Tujuan kariermu"
                subtitle="Supaya kami tahu jenis lowongan yang kamu cari."
              />

              <div>
                <p id="label-status-kerja" className="block text-sm font-semibold mb-1.5">
                  Status kerja saat ini <span className="text-[#C0341A]">*</span>
                </p>
                <div role="radiogroup" aria-labelledby="label-status-kerja" className="grid sm:grid-cols-2 gap-2">
                  {WORK_STATUS_OPTIONS.map((opt) => {
                    const active = form.work_status === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => update("work_status", opt)}
                        className={`min-h-11 text-left rounded-xl border-2 px-3.5 py-2.5 text-sm transition ${
                          active
                            ? "border-[#0A5BE0] bg-[#0A5BE0]/[4%] font-semibold"
                            : "border-[color:var(--border)] bg-white hover:bg-black/[3%]"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <div className={`h-4 w-4 rounded-full border-2 grid place-items-center shrink-0 ${
                            active ? "border-[#0A5BE0]" : "border-[color:var(--border)]"
                          }`}>
                            {active && <div className="h-2 w-2 rounded-full bg-[#0A5BE0]" />}
                          </div>
                          <span>{opt}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <Field
                label="Pekerjaan yang kamu incar"
                required
                icon={Briefcase}
                value={form.job_goal}
                onChange={(v) => update("job_goal", v)}
                placeholder="Product Manager di startup fintech / sustainability"
              />
              <Field
                label="Lokasi kerja yang kamu inginkan"
                required
                icon={MapPin}
                value={form.location_goal}
                onChange={(v) => update("location_goal", v)}
                placeholder="Denpasar, Bali · atau remote untuk SEA"
              />

              <div className="pt-2 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => { setError(null); setStep(0); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                  className="min-h-11 px-5 rounded-xl border-2 border-[color:var(--border)] bg-white text-sm font-semibold hover:bg-black/[3%] transition inline-flex items-center gap-2"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Kembali
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-11 px-6 rounded-xl gradient-primary text-white font-semibold text-sm hover:opacity-90 transition disabled:opacity-60 inline-flex items-center gap-2"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Menyimpan…
                    </>
                  ) : (
                    <>
                      <Rocket className="h-4 w-4" aria-hidden="true" /> Daftar dan lanjut masuk
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </form>

        {/* Trust strip */}
        <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-2 sm:gap-4 text-xs text-muted-foreground">
          <div className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-[#146B3D]" aria-hidden="true" />
            Data disimpan di database Supabase milik proyek ini
          </div>
          <span className="hidden sm:inline" aria-hidden="true">·</span>
          <div className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 text-[#146B3D]" aria-hidden="true" />
            <Link to="/terms" className="underline underline-offset-2">Baca Ketentuan dan Privasi</Link>
            <span aria-hidden="true"> · </span>
            <Link to="/privacy" className="underline underline-offset-2">Kebijakan Privasi</Link>
          </div>
        </div>
      </main>
    </div>
  );
}

// SectionHeader : judul bagian formulir (ikon, judul, subjudul). Hanya tampilan.
function SectionHeader({ icon: Icon, title, subtitle }: { icon: typeof User; title: string; subtitle: string }) {
  return (
    <div className="flex items-start gap-3 pb-2">
      <div className="h-9 w-9 rounded-lg gradient-primary grid place-items-center text-white shrink-0">
        <Icon className="h-4 w-4" />
      </div>
      <div>
        <h2 className="font-display text-lg font-extrabold tracking-tight">{title}</h2>
        <p className="text-sm text-muted-foreground">{subtitle}</p>
      </div>
    </div>
  );
}

// Field : kolom isian berlabel. Props: label, required, type, icon, value, onChange(nilai baru), placeholder, min, max.
// `useId()` membuat id unik agar `htmlFor` pada label terhubung ke input (pembaca layar membacakan labelnya).
function Field({
  label,
  required,
  type = "text",
  icon: Icon,
  value,
  onChange,
  placeholder,
  min,
  max,
}: {
  label: string;
  required?: boolean;
  type?: string;
  icon: typeof User;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  min?: number;
  max?: number;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold mb-1.5">
        {label} {required && <span className="text-[#C0341A]">*</span>}
      </label>
      <div className="relative">
        <Icon className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
        <input
          id={id}
          required={required}
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          min={min}
          max={max}
          className="w-full h-12 pl-10 pr-3 rounded-xl border-2 border-[color:var(--border)] bg-white text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/30 focus:border-[#0A5BE0] transition"
        />
      </div>
    </div>
  );
}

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
  // Judul tab peramban untuk halaman ini.
  head: () => ({ meta: [{ title: "Daftar Akses Awal — Applify" }] }),
  // Komponen yang digambar untuk rute /waitinglist (halaman publik, tanpa `beforeLoad`).
  component: WaitinglistPage,
});

// WORK_STATUS_OPTIONS : pilihan status kerja. `as const` membuat tipenya tuple literal read-only (bukan string[] biasa).
const WORK_STATUS_OPTIONS = [
  // Pilihan 1: mahasiswa aktif.
  "Mahasiswa Aktif",
  // Pilihan 2: lulusan baru.
  "Fresh Graduate (< 1 tahun)",
  // Pilihan 3: pekerja paruh waktu.
  "Part-time Worker",
  // Pilihan 4: pekerja penuh waktu.
  "Full-time Worker",
  // Pilihan 5: freelance atau gig.
  "Freelance / Gig",
  // Pilihan 6: sedang tidak bekerja.
  "Menganggur",
  // Pilihan 7: lainnya.
  "Lainnya",
] as const;

// FormState : bentuk semua isian formulir; semuanya string (umur diubah ke angka saat dikirim).
interface FormState {
  // Nama lengkap (teks).
  full_name: string;
  // Asal universitas (teks).
  university: string;
  // Umur sebagai teks; diubah menjadi angka saat dikirim.
  age: string;
  // Program studi.
  major: string;
  // Status kerja yang dipilih dari daftar di atas.
  work_status: string;
  // Pekerjaan yang diincar.
  job_goal: string;
  // Lokasi kerja yang diinginkan.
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
  /**
   * Seluruh isian formulir dalam satu objek state; `useState<FormState>(INITIAL)` memberi nilai awal kosong dan tipe ketat.
   * Cara lain yang hasilnya sama: satu `useState` per kolom (tujuh variabel); satu objek lebih ringkas karena pengubahnya satu fungsi (`update`).
   */
  const [form, setForm] = useState<FormState>(INITIAL);
  // `true` selama data sedang dikirim ke Supabase (tombol dinonaktifkan).
  const [submitting, setSubmitting] = useState(false);
  // Pesan galat merah di atas formulir; null = tidak ada.
  const [error, setError] = useState<string | null>(null);
  // Langkah formulir aktif: 0 (data diri) atau 1 (tujuan karier).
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
    // Nama kosong: kembalikan pesan galat.
    if (!form.full_name.trim()) return "Nama lengkap wajib diisi.";
    // Universitas kosong: pesan galat.
    if (!form.university.trim()) return "Asal universitas wajib diisi.";
    // Ubah teks umur menjadi bilangan bulat basis 10.
    const ageNum = parseInt(form.age, 10);
    // Umur kosong, bukan angka, atau di luar 14 sampai 100: pesan galat.
    if (!form.age || isNaN(ageNum) || ageNum < 14 || ageNum > 100) return "Umur harus 14–100.";
    // Program studi kosong: pesan galat.
    if (!form.major.trim()) return "Program studi wajib diisi.";
    // Semua lolos: null berarti tidak ada galat.
    return null;
  };

    // onNext : submit langkah 1. `preventDefault` mencegah browser memuat ulang halaman; bila lolos validasi, pindah ke langkah 2 dan gulir ke atas.
  const onNext = (e: FormEvent) => {
    // Mencegah submit bawaan peramban (memuat ulang halaman).
    e.preventDefault();
    // Periksa langkah 1.
    const err = validateStep0();
    // Ada galat: tampilkan lalu berhenti.
    if (err) { setError(err); return; }
    // Hapus galat lama.
    setError(null);
    // Pindah ke langkah 2.
    setStep(1);
    // Gulir halaman ke atas dengan animasi halus.
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

    // onSubmit : submit langkah 2 (menyimpan data). Urutan: cek honeypot, cek jeda 60 detik, validasi tiga isian wajib, susun payload,
    // insert, lalu tindak lanjut sukses atau gagal.
  const onSubmit = async (e: FormEvent) => {
    // Mencegah submit bawaan peramban.
    e.preventDefault();
        // Honeypot terisi berarti kemungkinan bot: berhenti tanpa menyimpan apa pun dan tanpa petunjuk alasan sebenarnya.
    /**
     * Jebakan bot (honeypot): kolom tersembunyi yang tidak terlihat manusia; bot yang mengisi semua kolom ikut mengisinya. Bila terisi, kiriman ditolak diam-diam.
     * Kalau diubah: bila pemeriksaan dihapus, bot bisa membanjiri tabel waitinglist dengan data sampah.
     */
    if (shouldBlockHoneypot(honeypot)) {
      // Pesan netral agar bot tidak tahu penyebab penolakan.
      setError("Permintaan tidak dapat diproses.");
      // Berhenti tanpa menyimpan apa pun.
      return;
    }
        // Jeda lokal: waktu kirim terakhir disimpan di localStorage. Blok try/catch kosong karena localStorage bisa tidak tersedia
        // (mode privat atau diblokir); bila gagal dibaca, jeda diabaikan.
    // Blok `try`: akses localStorage bisa gagal (mode privat).
    try {
      // Baca waktu kirim terakhir (milidetik) dari localStorage; 0 bila belum ada.
      const lastSent = Number(localStorage.getItem("applify:waitinglist-last-submit") || "0");
      // Bila baru mengirim kurang dari 60 detik lalu (60_000 ms), tolak.
      if (Number.isFinite(lastSent) && lastSent > 0 && Date.now() - lastSent < 60_000) {
        // Pesan untuk pengguna.
        setError("Tunggu sekitar satu menit sebelum mengirim ulang formulir akses awal.");
        // Berhenti.
        return;
      }
    } catch {}
    // Status kerja belum dipilih: pesan lalu berhenti.
    if (!form.work_status) { setError("Pilih status kerja saat ini."); return; }
    // Pekerjaan incaran kosong: pesan lalu berhenti.
    if (!form.job_goal.trim()) { setError("Pekerjaan yang kamu incar wajib diisi."); return; }
    // Lokasi kosong: pesan lalu berhenti.
    if (!form.location_goal.trim()) { setError("Lokasi kerja yang kamu inginkan wajib diisi."); return; }
    // Hapus galat lama.
    setError(null);
    // Nyalakan penanda kirim.
    setSubmitting(true);

        // payload : data yang dikirim. Teks dipangkas (`trim`) dan dipotong (`slice`) agar tidak melebihi batas panjang kolom.
        // email dan user_id hanya terisi bila pengunjung login (`?.` dan `??` mengubah kosong menjadi null).
        // user_agent dan referrer = jejak asal pendaftaran; `typeof ... !== "undefined"` mengamankan bila kode dijalankan di luar browser.
    /**
     * Data yang dikirim; teks dipangkas dan dipotong agar tidak membengkak (misalnya nama maksimal 120 karakter).
     * Contoh: `{ full_name: "Citra Pratiwi", university: "Universitas Udayana", age: 22, major: "Teknik Informatika", work_status: "Mahasiswa Aktif", job_goal: "...", location_goal: "...", email: null, user_id: null, user_agent: "...", referrer: "" }`.
     */
    const payload = {
      // Nama dipangkas dan dipotong 120 karakter.
      full_name: form.full_name.trim().slice(0, 120),
      // Universitas dipotong 160 karakter.
      university: form.university.trim().slice(0, 160),
      // Umur sebagai angka.
      age: parseInt(form.age, 10),
      // Program studi dipotong 120 karakter.
      major: form.major.trim().slice(0, 120),
      // Status kerja apa adanya (sudah dari daftar pilihan).
      work_status: form.work_status,
      // Pekerjaan incaran dipotong 200 karakter.
      job_goal: form.job_goal.trim().slice(0, 200),
      // Lokasi dipotong 120 karakter.
      location_goal: form.location_goal.trim().slice(0, 120),
      // Email hanya bila pengunjung login; selain itu null.
      email: user?.email ?? null,
      // Id pengguna hanya bila login; selain itu null.
      user_id: user?.id ?? null,
      // String User-Agent peramban (jejak asal pendaftaran); null di lingkungan tanpa `navigator`.
      user_agent: typeof navigator !== "undefined" ? navigator.userAgent : null,
      // Halaman asal (referrer); null di lingkungan tanpa `document`.
      referrer: typeof document !== "undefined" ? document.referrer : null,
    };

        // Padanan SQL: INSERT INTO waitinglist (full_name, university, age, major, work_status, job_goal, location_goal, email, user_id, user_agent, referrer) VALUES (...).
        // Siapa yang boleh menyisipkan ditentukan kebijakan RLS di database, bukan oleh kode ini.
    /**
     * Simpan ke tabel waitinglist. Padanan SQL: `INSERT INTO waitinglist (full_name, university, age, major, work_status, job_goal, location_goal, email, user_id, user_agent, referrer) VALUES (...)`. Padanan Eloquent: `Waitinglist::create($payload)`.
     * Siapa yang boleh menyisipkan ditentukan kebijakan RLS di database; `{ error: dbErr }` = destructuring dengan ganti nama (supabase-js mengembalikan galat, tidak melemparnya).
     * Cara lain yang hasilnya sama: `.insert(payload).then(({ error }) => ...)`; `await` membuat urutan kode turun ke bawah dan lebih mudah dibaca.
     * Kalau diubah: bila batas panjang (`slice`) dihapus, isian sangat panjang bisa disimpan; bila `user_id` diisi dari klien selain sesi, RLS harus menolaknya.
     */
    const { error: dbErr } = await supabase.from("waitinglist").insert(payload);
    // Matikan penanda kirim.
    setSubmitting(false);

    // Gagal simpan.
    if (dbErr) {
      // Tampilkan pesan galat di formulir.
      setError("Data belum tersimpan. Periksa koneksi lalu coba lagi.");
      // Tampilkan notifikasi galat (toast).
      toast.error("Pendaftaran belum berhasil. Coba lagi sebentar lagi.");
      // Berhenti.
      return;
    }

        // Catat bahwa pengguna sudah mendaftar dan kapan, untuk jeda berikutnya. try/catch kosong karena localStorage bisa tidak tersedia.
    // Blok `try`: akses localStorage bisa gagal.
    try {
      // Tandai peramban ini sudah mendaftar.
      localStorage.setItem("applify:waitinglist-joined", "1");
      // Simpan waktu kirim untuk jeda 60 detik berikutnya.
      localStorage.setItem("applify:waitinglist-last-submit", String(Date.now()));
    } catch {}
    // Notifikasi sukses.
    toast.success("Terima kasih, kamu sudah terdaftar.");
    // Pindah ke halaman masuk.
    navigate({ to: "/login" });
  };

    // progress : persentase untuk bilah kemajuan (50 di langkah 1, 100 di langkah 2).
  // Persentase bilah kemajuan: 50 di langkah 1, 100 di langkah 2.
  const progress = step === 0 ? 50 : 100;

    // STRUKTUR TAMPILAN (JSX di bawah): kepala halaman dengan tautan beranda; judul; bilah kemajuan; satu <form> yang isinya
    // berganti menurut `step`: langkah 0 (empat isian lalu tombol Lanjut) atau langkah 1 (pilihan status kerja berupa radio,
    // dua isian, tombol Kembali dan Daftar). Kolom honeypot disembunyikan dari manusia lewat kelas sr-only dan aria-hidden.
    // Pesan galat tampil di kotak role="alert". Di bawah form ada tautan ke Ketentuan dan Kebijakan Privasi.
  return (
    // Pembungkus halaman penuh.
    <div className="min-h-screen bg-[#F4F1E8]">
      {/* Kepala halaman yang menempel di atas. */}
      <header className="sticky top-0 z-30 backdrop-blur-md bg-[#F4F1E8]/85 border-b border-[color:var(--border)]">
        {/* Isi kepala: logo di kiri dan tautan kembali di kanan. */}
        <div className="max-w-3xl mx-auto px-4 md:px-8 h-16 flex items-center justify-between">
          {/* Logo Applify yang menautkan ke beranda. */}
          <Link to="/" className="flex items-center gap-2">
            <div className="grid h-9 w-9 place-items-center rounded-lg gradient-primary text-white font-bold">A</div>
            <span className="text-lg font-bold">Applify</span>
          </Link>
          {/* Tautan teks "Kembali ke beranda". */}
          <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke beranda
          </Link>
        </div>
      </header>

      {/* Area isi utama. */}
      <main className="max-w-3xl mx-auto px-4 md:px-8 py-10 md:py-16">
        {/* Hero */}
        {/* Bagian hero: label, judul, penjelasan. */}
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
        {/* Bilah kemajuan. */}
        <div className="mt-8 mb-6">
          {/* Teks "Langkah n dari 2" dan persentase. */}
          <div className="flex items-center justify-between text-xs text-muted-foreground mb-1.5">
            <span>Langkah {step + 1} dari 2</span>
            <span>{progress}%</span>
          </div>
          {/* Latar bilah (role progressbar untuk pembaca layar). */}
          <div role="progressbar" aria-label="Kemajuan formulir" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} className="h-1.5 w-full rounded-full bg-black/[8%] overflow-hidden">
            {/* Isi bilah: lebar mengikuti persen. */}
            <div
              className="h-full gradient-primary transition-all duration-500"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>

        {/* Form card */}
        {/* Formulir: submit memanggil `onNext` di langkah 1 atau `onSubmit` di langkah 2. */}
        <form
          onSubmit={step === 0 ? onNext : onSubmit}
          className="glass rounded-3xl p-6 md:p-8 space-y-5"
        >
          {/* Kolom jebakan bot, disembunyikan dari manusia dan pembaca layar. */}
          <div className="sr-only" aria-hidden="true">
            <label htmlFor="wl-hp-confirm">Jangan isi kolom ini</label>
            {/* Input jebakan; `tabIndex={-1}` mencegah fokus dengan Tab; atribut `data-lpignore` dan `data-1p-ignore` meminta pengelola sandi tidak mengisinya. */}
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
          {/* Kotak galat hanya bila `error` terisi. */}
          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-[#C0341A]/30 bg-[#C0341A]/[6%] p-3 text-sm text-[#C0341A]">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {/* Langkah 1: data diri. */}
          {step === 0 && (
            <>
              {/* Judul bagian. */}
              <SectionHeader
                icon={User}
                title="Biar kenalan dulu"
                subtitle="Supaya kami tahu siapa yang mendaftar."
              />
              {/* Kolom nama lengkap. */}
              <Field
                label="Nama lengkap"
                required
                icon={User}
                value={form.full_name}
                onChange={(v) => update("full_name", v)}
                placeholder="Citra Pratiwi"
              />
              {/* Kolom universitas. */}
              <Field
                label="Asal universitas / kampus"
                required
                icon={GraduationCap}
                value={form.university}
                onChange={(v) => update("university", v)}
                placeholder="Universitas Udayana"
              />
              {/* Baris dua kolom: umur dan program studi. */}
              <div className="grid sm:grid-cols-2 gap-4">
                {/* Kolom umur (angka 14 sampai 100). */}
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
                {/* Kolom program studi. */}
                <Field
                  label="Program studi"
                  required
                  icon={BookOpen}
                  value={form.major}
                  onChange={(v) => update("major", v)}
                  placeholder="Teknik Informatika"
                />
              </div>

              {/* Baris tombol "Lanjut". */}
              <div className="pt-2 flex justify-end">
                {/* Tombol Lanjut: `type="submit"` memicu `onNext`. */}
                <button
                  type="submit"
                  className="h-11 px-6 rounded-xl gradient-primary text-white font-semibold text-sm hover:opacity-90 transition inline-flex items-center gap-2"
                >
                  Lanjut <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </>
          )}

          {/* Langkah 2: tujuan karier. */}
          {step === 1 && (
            <>
              {/* Judul bagian. */}
              <SectionHeader
                icon={Briefcase}
                title="Tujuan kariermu"
                subtitle="Supaya kami tahu jenis lowongan yang kamu cari."
              />

              {/* Pilihan status kerja. */}
              <div>
                <p id="label-status-kerja" className="block text-sm font-semibold mb-1.5">
                  Status kerja saat ini <span className="text-[#C0341A]">*</span>
                </p>
                {/* Grup radio (`role="radiogroup"`). */}
                <div role="radiogroup" aria-labelledby="label-status-kerja" className="grid sm:grid-cols-2 gap-2">
                  {/* Satu tombol radio untuk tiap pilihan status kerja. */}
                  {WORK_STATUS_OPTIONS.map((opt) => {
                    // Pilihan ini sedang terpilih bila sama dengan state.
                    const active = form.work_status === opt;
                    return (
                      // Tombol pilihan; klik mengisi `work_status`.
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

              {/* Kolom pekerjaan incaran. */}
              <Field
                label="Pekerjaan yang kamu incar"
                required
                icon={Briefcase}
                value={form.job_goal}
                onChange={(v) => update("job_goal", v)}
                placeholder="Product Manager di startup fintech / sustainability"
              />
              {/* Kolom lokasi kerja. */}
              <Field
                label="Lokasi kerja yang kamu inginkan"
                required
                icon={MapPin}
                value={form.location_goal}
                onChange={(v) => update("location_goal", v)}
                placeholder="Denpasar, Bali · atau remote untuk SEA"
              />

              {/* Baris tombol Kembali dan Daftar. */}
              <div className="pt-2 flex items-center justify-between gap-3">
                {/* Tombol Kembali: bersihkan galat, kembali ke langkah 1, gulir ke atas. */}
                <button
                  type="button"
                  onClick={() => { setError(null); setStep(0); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                  className="min-h-11 px-5 rounded-xl border-2 border-[color:var(--border)] bg-white text-sm font-semibold hover:bg-black/[3%] transition inline-flex items-center gap-2"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Kembali
                </button>
                {/* Tombol Daftar: `type="submit"` memicu `onSubmit`; dinonaktifkan selama `submitting`. */}
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-11 px-6 rounded-xl gradient-primary text-white font-semibold text-sm hover:opacity-90 transition disabled:opacity-60 inline-flex items-center gap-2"
                >
                  {/* Saat mengirim tampilkan pemutar dan "Menyimpan", selain itu ikon roket dan "Daftar dan lanjut masuk". */}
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
        {/* Baris kepercayaan di bawah formulir. */}
        <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-2 sm:gap-4 text-xs text-muted-foreground">
          {/* Pernyataan tempat data disimpan. */}
          <div className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-[#146B3D]" aria-hidden="true" />
            Data disimpan di database Supabase milik proyek ini
          </div>
          <span className="hidden sm:inline" aria-hidden="true">·</span>
          {/* Tautan ke Ketentuan dan Kebijakan Privasi. */}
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
// Komponen judul bagian: menerima ikon, judul, dan subjudul.
function SectionHeader({ icon: Icon, title, subtitle }: { icon: typeof User; title: string; subtitle: string }) {
  // Mengembalikan JSX judul bagian.
  return (
    // Baris ikon dan teks.
    <div className="flex items-start gap-3 pb-2">
      {/* Kotak ikon. */}
      <div className="h-9 w-9 rounded-lg gradient-primary grid place-items-center text-white shrink-0">
        <Icon className="h-4 w-4" />
      </div>
      {/* Kolom judul dan subjudul. */}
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
  // Teks label kolom.
  label,
  // Wajib diisi atau tidak.
  required,
  // Tipe input (bawaan teks).
  type = "text",
  // Komponen ikon di kiri kolom.
  icon: Icon,
  // Nilai saat ini.
  value,
  // Fungsi yang dipanggil dengan nilai baru tiap ketikan.
  onChange,
  // Teks contoh di kolom.
  placeholder,
  // Nilai minimum (untuk angka).
  min,
  // Nilai maksimum (untuk angka).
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
  // Id unik yang dibuat React untuk menghubungkan label dengan input.
  const id = useId();
  return (
    // Pembungkus satu kolom.
    <div>
      {/* Label; `htmlFor` menunjuk ke `id` input. */}
      <label htmlFor={id} className="block text-sm font-semibold mb-1.5">
        {label} {required && <span className="text-[#C0341A]">*</span>}
      </label>
      {/* Pembungkus relatif untuk ikon. */}
      <div className="relative">
        {/* Ikon di kiri kolom. */}
        <Icon className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
        {/* Input terkontrol: nilai dari props, tiap ketikan memanggil `onChange`. */}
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

/**
 * ProfileEditors.tsx
 * ==================
 *
 * PERAN FILE
 * Kumpulan empat editor daftar untuk halaman Profil: ExperienceEditor (pengalaman kerja), EducationEditor (pendidikan),
 * SkillsEditor (skill), dan AchievementEditor (penghargaan dan publikasi). Tiap editor menampilkan daftar item yang sudah
 * ada (kartu atau kapsul), tombol Ubah dan Hapus per item, dan satu formulir tambah atau ubah yang muncul di bawah daftar.
 * Dilengkapi komponen kecil bersama: Field (label + input + pesan galat), EmptyState (tampilan "belum ada data"),
 * FormShell (bingkai form dengan tombol Simpan dan Batal), dan DeleteButton (hapus dengan konfirmasi di tempat).
 *
 * PEMBAGIAN TUGAS (penting untuk dipahami)
 * Editor di file ini hanya mengurus TAMPILAN dan state formulir (formulir mana yang terbuka, isi ketikan, galat validasi,
 * status menyimpan). Tiga hal lain dikerjakan pihak lain:
 * - Aturan validasi, pemetaan baris database <-> isian form, dan pengurutan ada di src/lib/profileForms.ts (fungsi
 *   murni TypeScript tanpa React, jadi bisa dites dengan `node --test`).
 * - Penyimpanan ke database dilakukan induk lewat props `onSave` dan `onDelete`. Di src/routes/profile.tsx fungsi itu
 *   memanggil profileService (src/services/profileService.ts) yang memakai klien Supabase terhadap tabel
 *   `work_experiences`, `education`, `user_skills`, dan `achievements` (user_id diambil dari sesi login saat insert).
 * - Daftar `items` datang dari induk (state di profile.tsx); setelah onSave sukses induk memperbarui state itu dan editor
 *   ikut digambar ulang.
 *
 * POSISI DI ALUR APPLIFY
 * Data yang diisi di sini adalah bahan draf lamaran: menurut teks di layar, draf AI memakai maksimal tiga pengalaman
 * terbaru, daftar skill, riwayat pendidikan, dan penghargaan yang tercantum di sini (dan hanya yang tercantum). Dipanggil
 * oleh src/routes/profile.tsx: ExperienceEditor di langkah 2; EducationEditor, SkillsEditor, dan AchievementEditor di
 * langkah 3.
 *
 * ANALOGI LARAVEL
 * Ini setara satu set halaman CRUD (resource controller): daftar (index), formulir tambah (create) dan ubah (edit), simpan
 * (store atau update), dan hapus (destroy). `validateExperience` dan kawan-kawannya setara aturan di FormRequest::rules();
 * `onSave` setara Controller@store atau update; profileService setara Repository dengan Eloquent
 * (`supabase.from("education").insert(...)` ~ `Education::create(...)`).
 *
 * DAFTAR ISI (urutan di file)
 * - Konstanta kelas Tailwind: inputCls, textareaCls, labelCls, dashedBtn.
 * - Field, EmptyState, FormShell: komponen tampilan kecil bersama (tidak diekspor).
 * - DeleteButton (diekspor): hapus dua langkah.
 * - labelOf: mencari label tampilan dari nilai.
 * - ExperienceEditor, EducationEditor, SkillsEditor, AchievementEditor (semua diekspor).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa tidak ada tombol Simpan untuk seluruh halaman?"
 *    Tiap item disimpan sendiri begitu Simpan di formulirnya ditekan (komentar di profile.tsx menyebut "each change is saved
 *    right away"). Itu sebabnya ada onSave dan onDelete per item.
 * 2. "Untuk apa prop onEditingChange?"
 *    Memberi tahu induk bahwa sebuah formulir sedang terbuka. Induk memakainya untuk memperingatkan sebelum pindah langkah
 *    atau menutup tab (hasOpenEditor dan beforeunload di profile.tsx), supaya ketikan yang belum disimpan tidak hilang.
 * 3. "Kenapa validasi tidak ditulis di komponen?"
 *    Supaya aturan bisa dites tanpa browser dan dipakai ulang oleh bagian lain. Komponen cuma memanggil validateX(form) dan
 *    menampilkan hasilnya: `{ ok: true, row }` atau `{ ok: false, errors }`.
 * 4. "Apa yang terjadi bila penyimpanan gagal?"
 *    onSave melempar galat; submit menangkapnya, menampilkan pesan dari saveFailureMessage, dan formulir TETAP terbuka dengan
 *    isian yang sama, jadi pengguna tidak perlu mengetik ulang.
 */

// useState, useEffect, useId: hook React, yaitu fungsi khusus berawalan "use" yang hanya boleh dipanggil di tingkat atas
// fungsi komponen. Masing-masing dijelaskan di tempat pemakaian pertamanya (useState di DeleteButton, useEffect dan useId
// di ExperienceEditor). ReactNode = tipe "apa saja yang bisa dirender" (teks, elemen, null); kata `type` di depan berarti
// hanya tipe TypeScript yang dihapus saat kompilasi.
import { useEffect, useId, useState, type ReactNode } from "react";
// lucide-react: pustaka ikon SVG; tiap nama adalah komponen yang dipakai seperti tag (<Pencil />). Pemakaian di file ini:
// Briefcase (kosong: pengalaman), GraduationCap (pendidikan), Wrench (skill), Trophy (penghargaan), Building2 (avatar
// perusahaan), Calendar, MapPin, Layers (info baris pengalaman), Star (butir pencapaian), Pencil (ubah), Trash2 (hapus),
// Plus (tambah), X (tutup atau hapus kapsul), Loader2 (ikon berputar saat menyimpan), AlertCircle (ikon pesan galat).
import {
  Briefcase, GraduationCap, Wrench, Building2, Calendar, MapPin, Layers, Star, // ikon lucide-react: pekerjaan, pendidikan, perkakas (skill), gedung, kalender, lokasi, lapisan, bintang
  Pencil, Trash2, Plus, X, Loader2, AlertCircle, Trophy, // ikon lucide-react: ubah, hapus, tambah, tutup, spinner, peringatan, piala
} from "lucide-react";
// Semua yang diimpor dari src/lib/profileForms.ts, dikelompokkan:
// - Batas dan pilihan: LIMITS (batas panjang kolom), ACHIEVEMENT_*_MAX (batas judul, penerbit, deskripsi penghargaan),
//   DEGREE_SUGGESTIONS (saran jenjang untuk datalist), EMPLOYMENT_TYPES, LOCATION_TYPES, PROFICIENCY_LEVELS,
//   SKILL_CATEGORIES, ACHIEVEMENT_CATEGORIES (isi dropdown).
// - Pembuat form: empty*Form() = form kosong untuk "Tambah"; *ToForm(baris) = mengubah baris database menjadi isian form
//   (semua isian berbentuk teks, karena begitulah nilai input HTML).
// - Validator: validate*(form) mengembalikan { ok: true, row } atau { ok: false, errors }.
// - Pengurut: sort* mengurutkan daftar untuk ditampilkan.
// - Format tampilan: formatMonthYear, hasYearOnlyExperienceNote, normalizeAchievements, normalizeStringList,
//   achievementDetails.
// - saveFailureMessage: pesan galat ramah untuk penyimpanan yang gagal.
// - Tipe (hanya TypeScript): *Form = bentuk isian form, *Row = bentuk baris yang dikirim ke database, FieldErrors<F> =
//   objek pesan galat per kolom F.
import {
  ACHIEVEMENT_CATEGORIES, // opsi jenis penghargaan untuk dropdown
  ACHIEVEMENT_DESCRIPTION_MAX, // batas panjang deskripsi penghargaan
  ACHIEVEMENT_ISSUER_MAX, // batas panjang penyelenggara penghargaan
  ACHIEVEMENT_TITLE_MAX, // batas panjang judul penghargaan
  DEGREE_SUGGESTIONS, // saran jenjang pendidikan untuk datalist
  saveFailureMessage, // mengubah galat simpan menjadi pesan Indonesia
  EMPLOYMENT_TYPES, // opsi jenis pekerjaan
  LIMITS, // batas panjang tiap kolom formulir
  LOCATION_TYPES, // opsi model kerja (lokasi)
  PROFICIENCY_LEVELS, // opsi tingkat kemahiran skill
  SKILL_CATEGORIES, // opsi kategori skill
  achievementDetails, // menyusun teks meta dan deskripsi penghargaan untuk kartu
  achievementToForm, // baris database menjadi nilai awal formulir penghargaan
  emptyAchievementForm, // formulir penghargaan kosong
  emptyEducationForm, // formulir pendidikan kosong
  emptyExperienceForm, // formulir pengalaman kosong
  emptySkillForm, // formulir skill kosong
  educationToForm, // baris pendidikan menjadi nilai awal formulir
  experienceToForm, // baris pengalaman menjadi nilai awal formulir
  formatMonthYear, // tanggal menjadi teks bulan dan tahun
  hasYearOnlyExperienceNote, // apakah catatan menandai "hanya tahun"
  normalizeAchievements, // kolom pencapaian menjadi daftar teks
  normalizeStringList, // kolom daftar menjadi array string bersih
  skillToForm, // baris skill menjadi nilai awal formulir
  sortAchievements, // mengurutkan penghargaan
  sortEducation, // mengurutkan pendidikan
  sortExperiences, // mengurutkan pengalaman
  sortSkills, // mengurutkan skill
  validateAchievementForm, // validasi formulir penghargaan: { ok, row } atau { ok:false, errors }
  validateEducation, // validasi formulir pendidikan
  validateExperience, // validasi formulir pengalaman
  validateSkill, // validasi formulir skill
  type AchievementForm, // tipe isian formulir penghargaan (semua string)
  type AchievementRow, // tipe baris penghargaan siap simpan
  type EducationForm, // tipe isian formulir pendidikan
  type EducationRow, // tipe baris pendidikan siap simpan
  type ExperienceForm, // tipe isian formulir pengalaman
  type ExperienceRow, // tipe baris pengalaman siap simpan
  type FieldErrors, // tipe pesan galat per kolom
  type SkillForm, // tipe isian formulir skill
  type SkillRow, // tipe baris skill siap simpan
} from "@/lib/profileForms";

// Tailwind CSS: kelas utilitas, satu kelas = satu deklarasi CSS (`h-11` tinggi 44px, `rounded-lg` sudut membulat,
// `border-2` garis tebal 2px, `px-4` padding kiri-kanan). `bg-black/[4%]` = hitam dengan opasitas 4 persen. Awalan
// menentukan kapan berlaku: `focus:` saat input fokus, `hover:` saat kursor di atas, `sm:` pada layar sedang ke atas.
// `aria-[invalid=true]:border-red-400` = garis merah bila elemen punya atribut aria-invalid="true"; itu sebabnya input di
// bawah diberi `aria-invalid={!!errors.xxx}`. Warna #0A5BE0 adalah biru merek Applify.
// inputCls: kelas untuk <input> dan <select>.
// Same look as the other profile steps (Step1Basic): bordered grey inputs, #0A5BE0 accents.
const inputCls =
  "mt-1.5 w-full h-11 rounded-lg bg-black/[4%] border-2 border-black/[8%] px-4 text-sm focus:border-[#0A5BE0]/40 focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/10 transition-all duration-200 hover:border-black/[12%] aria-[invalid=true]:border-red-400";
// textareaCls: sama dengan inputCls, tetapi tinggi bebas (tanpa h-11) dan ada padding atas-bawah.
const textareaCls =
  "mt-1.5 w-full rounded-lg bg-black/[4%] border-2 border-black/[8%] px-4 py-3 text-sm focus:border-[#0A5BE0]/40 focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/10 transition-all duration-200 hover:border-black/[12%] aria-[invalid=true]:border-red-400";
// labelCls: huruf kecil abu-abu kapital kecil (uppercase) untuk label kolom.
const labelCls = "text-xs uppercase tracking-wider text-muted-foreground font-semibold";
// dashedBtn: tombol lebar penuh bergaris putus-putus untuk "Tambah ..." di bawah daftar.
const dashedBtn =
  "w-full h-11 rounded-xl border-2 border-dashed border-black/[12%] text-sm text-muted-foreground hover:border-[#0A5BE0]/40 hover:text-[#0A5BE0] hover:bg-[#0A5BE0]/[2%] transition-all duration-300 inline-flex items-center justify-center gap-2"; // kelas Tailwind tombol tambah dengan garis putus-putus

/**
 * Field: pembungkus satu kolom form: label di atas, kontrol input (`children`) di tengah, lalu pesan galat atau petunjuk.
 *
 * Props: label = teks label; htmlFor = id input yang dilabeli (klik label memfokuskan input, dan pembaca layar tahu
 * pasangannya); error = pesan galat (opsional); hint = petunjuk kecil (opsional); children = elemen input yang dimasukkan
 * pemanggil. `children` mirip `{{ $slot }}` pada Blade component.
 * Nilai kembali: <div> berisi label, children, dan (bila ada) satu paragraf pesan.
 * Aturan tampil: bila ada `error`, hanya galat yang tampil (merah, role="alert" supaya pembaca layar langsung
 * membacakannya) dan hint disembunyikan; kalau tidak ada galat tetapi ada `hint`, hint tampil; selain itu tidak ada paragraf
 * (`null`). Dua ternary bersarang: `error ? A : hint ? B : null`.
 *
 * KONSEP REACT DASAR (dijelaskan sekali di sini): komponen = fungsi biasa yang menerima satu objek `props` (argumen dari
 * pemanggil, padanan atribut Blade component `<x-field label="..." />`) dan mengembalikan JSX (tampilan). JSX = sintaks mirip
 * HTML di dalam JavaScript; `{ekspresi}` menyisipkan nilai (padanan `{{ $x }}`), `className` = atribut class,
 * `kondisi && <X />` menampilkan X hanya bila benar (padanan @if). Props bersifat baca-saja; untuk mengubah sesuatu di
 * pemanggil, komponen memanggil fungsi yang dilempar pemanggil (callback). Tipe props ditulis inline sebagai `{ nama: tipe }`;
 * tanda `?` berarti boleh tidak diberikan.
 *
 * Kalau diubah: menukar urutan ternary membuat hint menutupi galat; menghapus htmlFor memutus hubungan label dan input.
 */
function Field({ label, error, hint, children, htmlFor }: { label: string; error?: string; hint?: string; children: ReactNode; htmlFor: string }) {
  return ( // kembalikan satu kolom formulir: label, kontrol, lalu galat atau petunjuk
    <div>
      {/* Label yang terhubung ke kontrol lewat htmlFor. */}
      <label htmlFor={htmlFor} className={labelCls}>{label}</label>
      {/* Kontrol input yang dikirim pemanggil sebagai children. */}
      {children}
      {/* Galat (merah) menggantikan petunjuk bila ada; bila tidak ada galat tampil petunjuk, bila keduanya kosong tidak tampil apa pun. */}
      {error ? (
        <p className="mt-1 text-xs text-red-600 flex items-center gap-1" role="alert"><AlertCircle className="h-3 w-3 shrink-0" /> {error}</p>
      ) : hint ? (
        <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

/**
 * EmptyState: kartu bergaris putus-putus berisi ikon, judul, dan petunjuk, ditampilkan saat daftar masih kosong.
 *
 * Props: icon = komponen ikon yang dipilih pemanggil (misalnya Briefcase); title; hint.
 * Catatan sintaks: `{ icon: Icon, ... }` pada parameter berarti "ambil prop `icon` dan namai variabel lokalnya `Icon`".
 * Huruf kapital diperlukan karena di JSX tag berawalan huruf besar (`<Icon />`) dianggap komponen, sedangkan huruf kecil
 * dianggap elemen HTML biasa. Tipe `any` dipakai untuk ikon (tidak diketatkan).
 *
 * Kalau diubah: bila `Icon` ditulis huruf kecil, JSX mencoba membuat elemen HTML bernama "icon" dan ikon tidak tampil.
 */
function EmptyState({ icon: Icon, title, hint }: { icon: any; title: string; hint: string }) {
  return ( // kembalikan kotak "belum ada data"
    <div className="rounded-xl border-2 border-dashed border-black/[10%] bg-black/[2%] p-5 text-center">
      {/* Lingkaran ikon. */}
      <div className="h-10 w-10 rounded-full bg-[#0A5BE0]/10 text-[#0A5BE0] grid place-items-center mx-auto mb-2"><Icon className="h-5 w-5" /></div>
      {/* Judul keadaan kosong. */}
      <p className="text-sm font-semibold">{title}</p>
      {/* Petunjuk apa yang harus dilakukan. */}
      <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto leading-relaxed">{hint}</p>
    </div>
  );
}

/**
 * FormShell: bingkai bersama untuk formulir tambah atau ubah (judul, tombol tutup, isi, galat umum, Batal, Simpan).
 *
 * Props: title; saving = sedang menyimpan (mematikan Batal dan Simpan, menampilkan ikon berputar); onCancel = menutup
 * formulir; onSubmit = dipanggil saat formulir dikirim (dipasang editor sebagai fungsi `submit`-nya); error = galat umum
 * di bawah isian (mis. "Periksa kolom yang ditandai merah."); children = kolom-kolom form yang dilempar editor.
 * Cara kerja: `<form noValidate onSubmit={...}>`. `noValidate` mematikan balon validasi bawaan browser karena validasi
 * dilakukan oleh fungsi validate* di lib. Handler `(e) => { e.preventDefault(); onSubmit(); }` mencegah browser mengirim form
 * dan memuat ulang halaman (padanan `wire:submit.prevent`), lalu memanggil callback. Tombol Simpan bertipe submit, jadi
 * menekan Enter di sebuah input juga memicu pengiriman. Tombol X dan Batal bertipe button agar tidak ikut mengirim form.
 *
 * Kalau diubah: tanpa preventDefault, halaman memuat ulang dan state hilang. Bila `saving` tidak dipasang ke disabled,
 * pengguna bisa menekan Simpan berkali-kali dan membuat data ganda.
 */
// KONSEP: form dengan noValidate dan onSubmit yang memanggil e.preventDefault(). Browser tidak memakai validasi bawaan dan tidak memuat ulang halaman; validasi dikerjakan fungsi validate* di src/lib/profileForms.ts. Cara lain yang hasilnya sama: react-hook-form + zod. Kalau diubah: bila e.preventDefault() dihapus, tombol Simpan memuat ulang halaman (perilaku bawaan form HTML) dan isian hilang.
function FormShell({ title, saving, onCancel, onSubmit, error, children }: { title: string; saving: boolean; onCancel: () => void; onSubmit: () => void; error: string; children: ReactNode }) {
  return ( // kembalikan elemen form
    <form
      noValidate
      onSubmit={(e) => { e.preventDefault(); onSubmit(); }}
      className="rounded-xl border-2 border-[#0A5BE0]/30 bg-[#0A5BE0]/[3%] p-4 space-y-4"
    >
      {/* Baris judul form dan tombol tutup. */}
      <div className="flex items-center justify-between">
        {/* Judul form. */}
        <h4 className="text-sm font-semibold">{title}</h4>
        {/* Tombol X: menutup form lewat onCancel. */}
        <button type="button" onClick={onCancel} aria-label="Tutup formulir" className="min-h-11 min-w-11 rounded-lg grid place-items-center text-muted-foreground hover:bg-black/[6%]"><X className="h-4 w-4" /></button>
      </div>
      {/* Isi form (kolom-kolom) dari komponen pemanggil. */}
      {children}
      {/* Kotak galat umum, hanya bila error tidak kosong. */}
      {error && <p className="text-xs text-red-600 bg-red-50 border-2 border-red-100 rounded-lg p-2" role="alert">{error}</p>}
      {/* Baris tombol Batal dan Simpan. */}
      <div className="flex justify-end gap-2 pt-1">
        {/* Tombol Batal: menutup form tanpa menyimpan; mati saat menyimpan. */}
        <button type="button" onClick={onCancel} disabled={saving} className="min-h-11 px-4 rounded-lg border-2 border-black/[8%] bg-black/[4%] text-sm hover:bg-black/[7%] transition disabled:opacity-50">Batal</button>
        {/* Tombol Simpan (type submit memicu onSubmit); mati saat menyimpan. */}
        <button type="submit" disabled={saving} className="min-h-11 px-5 rounded-lg bg-[#0A5BE0] text-white text-sm font-semibold hover:bg-[#0A5BE0]/90 transition disabled:opacity-60 inline-flex items-center gap-2">
          {/* Spinner kecil saat menyimpan, lalu teks Simpan. */}
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} Simpan
        </button>
      </div>
    </form>
  );
}

// Catatan tambahan (JSDoc aslinya tepat di bawah): DeleteButton adalah komponen dua langkah dengan state lokal `asking`.
// Parameter: onConfirm = fungsi hapus sungguhan dari editor; busy = sedang menghapus item ini (tombol dimatikan); label =
// teks untuk aria-label dan tooltip, mis. "Hapus pengalaman X"; variant = "row" (ikon tempat sampah abu-abu) atau "chip"
// (ikon X putih di kapsul biru). Nilai kembali: salah satu dari tiga tampilan tombol. Urutan keputusan: (1) bila `asking`
// true tampilkan pasangan "Hapus" dan "Batal"; (2) bila chip, ikon X (atau ikon berputar saat busy); (3) selain itu ikon
// tempat sampah. Klik ikon hanya membuka konfirmasi (setAsking(true)), penghapusan baru terjadi saat "Hapus" ditekan.
// Kalau diubah: bila ikon langsung memanggil onConfirm, satu salah klik menghapus data tanpa konfirmasi. Bila
// `setAsking(false)` di tombol Hapus dilepas, tombol konfirmasi tetap tampil bila penghapusan gagal.
/**
 * Hapus dengan konfirmasi di tempat: ikon hapus, lalu "Hapus" dan "Batal". Dipakai pengalaman, pendidikan, skill,
 * dan penghargaan. Varian "chip" untuk kapsul biru (skill): ikon X putih dan tombol yang terbaca di atas biru.
 */
export function DeleteButton({ onConfirm, busy, label, variant = "row" }: { onConfirm: () => void; busy: boolean; label: string; variant?: "row" | "chip" }) {
  // useState(nilaiAwal) mengembalikan pasangan [nilai, fungsiPengubah]. React mengingat nilainya antar render; memanggil
  // fungsiPengubah menjadwalkan render ulang (fungsi komponen dipanggil lagi, JSX baru dibandingkan dengan yang lama, hanya
  // bagian yang berbeda disentuh di DOM). Padanan Laravel: properti publik komponen Livewire. Variabel biasa (let atau
  // const) tidak diingat antar render, state diingat.
  // asking = apakah sedang menampilkan "Hapus / Batal". Tiap item daftar punya DeleteButton sendiri, jadi konfirmasi satu
  // item tidak memengaruhi item lain.
  // State asking: false = tampil tombol hapus biasa; true = tampil pilihan Ya/Batal. Cara lain yang hasilnya sama: window.confirm() (dialog bawaan browser, tidak bisa digayakan dan memblokir halaman) atau komponen AlertDialog. Kalau diubah: bila onConfirm dipanggil langsung pada klik pertama, satu klik tidak sengaja langsung menghapus data.
  const [asking, setAsking] = useState(false);
  // Variabel turunan (dihitung tiap render): true bila varian kapsul biru.
  const chip = variant === "chip";
  // Tampilan 1: mode konfirmasi. Dua tombol kecil; Hapus memanggil onConfirm lalu langsung menutup mode konfirmasi
  // (setAsking(false) dulu, onConfirm sesudahnya). Kelas border putih dan teks putih hanya ditambahkan pada varian chip agar
  // terbaca di latar biru (`${chip ? ... : ""}` = sisipan kelas kondisional dalam template literal).
  if (asking) {
    return ( // mode konfirmasi: tampilkan tombol Ya dan Batal
      <span className="inline-flex items-center gap-1">
        {/* Tombol konfirmasi: tutup pilihan lalu jalankan onConfirm (hapus sungguhan); mati saat proses. */}
        <button type="button" onClick={() => { setAsking(false); onConfirm(); }} disabled={busy} aria-label={`Konfirmasi: ${label}`} className={`h-7 px-2 rounded-md bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-60${chip ? " border border-white/70" : ""}`}>Hapus</button>
        {/* Tombol batal: hanya menutup pilihan. */}
        <button type="button" onClick={() => setAsking(false)} aria-label={`Batal: ${label}`} className={chip ? "h-7 px-2 rounded-md border border-white/70 text-xs text-white hover:bg-white/20" : "h-7 px-2 rounded-md border-2 border-black/[8%] text-xs hover:bg-black/[5%]"}>Batal</button>
      </span>
    );
  }
  // Tampilan 2: varian kapsul. Saat `busy`, ikon X diganti ikon berputar (Loader2 dengan animate-spin) selama penghapusan.
  if (chip) {
    return ( // varian chip: tombol bulat kecil untuk kapsul skill
      <button type="button" onClick={() => setAsking(true)} disabled={busy} aria-label={label} title={label} className="h-6 w-6 rounded-full grid place-items-center hover:bg-white/20 disabled:opacity-50">
        {/* Spinner saat proses, ikon X selain itu. */}
        {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <X className="h-3 w-3" />}
      </button>
    );
  }
  // Tampilan 3 (bawaan): ikon tempat sampah untuk varian "row".
  return (
    <button type="button" onClick={() => setAsking(true)} disabled={busy} aria-label={label} title={label} className="h-7 w-7 rounded-md grid place-items-center text-muted-foreground hover:text-red-600 hover:bg-red-50 disabled:opacity-50"><Trash2 className="h-3.5 w-3.5" /></button>
  );
}

/**
 * labelOf: mencari teks tampilan dari sebuah nilai pada daftar pilihan.
 *
 * Contoh: labelOf(LOCATION_TYPES, "on-site") menghasilkan "Di kantor". Parameter: list = array objek { value, label } (tipe
 * ReadonlyArray menerima array `as const` dari profileForms); v = nilai yang dicari (unknown karena datang dari database).
 * Nilai kembali: label bila ketemu; bila tidak ketemu dan v berupa teks, v apa adanya (nilai lama di database tetap
 * terbaca); selain itu string kosong. `find(...)?.label` memakai optional chaining (undefined bila tidak ketemu),
 * `??` memberi cadangan hanya untuk null atau undefined.
 * Kalau diubah: menghapus cadangan `typeof v === "string" ? v : ""` membuat nilai yang tidak dikenal tampil kosong.
 */
const labelOf = (list: ReadonlyArray<{ value: string | number; label: string }>, v: unknown) => list.find((x) => x.value === v)?.label ?? (typeof v === "string" ? v : "");

// ================================================================================================
// Work experience
// ================================================================================================

/**
 * ExperienceEditor: editor daftar pengalaman kerja (tabel `work_experiences`). Dipakai di langkah 2 halaman Profil.
 * Editor lain di file ini (pendidikan, skill, penghargaan) memakai pola yang sama; perbedaannya dicatat di masing-masing.
 *
 * Props:
 * - items: baris pengalaman dari induk. Tipe `any[]` karena baris database tidak diketik ketat di sini.
 * - onSave(row, id): menyimpan satu item. `id` null = tambah baru, `id` berupa teks = ubah item itu. Mengembalikan Promise
 *   dan HARUS melempar galat bila gagal (itulah yang memicu pesan galat di formulir).
 * - onDelete(id): menghapus satu item.
 * - now (opsional): tanggal "hari ini" yang dipakai validasi. Hanya dilempar tes agar hasil tidak bergantung jam sistem;
 *   bila tidak diberikan, lib memakai `new Date()`.
 * - onEditingChange (opsional): dipanggil dengan true saat formulir terbuka dan false saat tertutup.
 * Nilai kembali: JSX berupa daftar kartu pengalaman + (formulir tambah atau ubah, atau tombol "Tambah Pengalaman Kerja").
 *
 * Konsep React di editor ini (dijelaskan sekali, dirujuk oleh tiga editor lain): useId (id unik stabil), useState (nilai
 * yang diingat dan memicu render ulang bila diubah), useEffect (efek samping sesudah render, lihat komentar di atas efeknya),
 * controlled input (isian form yang nilainya dipegang state: `value={form.x}` dan `onChange` yang memperbarui state).
 *
 * Langkah kerja sepanjang hidup komponen:
 * 1. Daftar digambar dari `items` (diurutkan sortExperiences: terbaru dulu).
 * 2. Klik "Tambah" memanggil open("new", form kosong); klik pensil memanggil open(id, experienceToForm(baris)).
 * 3. Pengguna mengisi form; tiap ketikan memanggil set(kolom, nilai).
 * 4. Simpan menjalankan submit: validasi -> onSave -> tutup formulir; atau tampilkan galat dan biarkan form terbuka.
 * 5. Hapus melewati DeleteButton (konfirmasi) lalu remove -> onDelete.
 *
 * Kalau diubah: bila `submit` tidak lagi memeriksa res.ok, data tidak valid (tanggal terbalik, kolom kosong) dikirim ke
 * database; bila setEditing(null) dilepas dari blok try, formulir tidak menutup sesudah sukses simpan.
 */
export function ExperienceEditor({ items, onSave, onDelete, now, onEditingChange }: {
  items: any[]; // daftar pengalaman dari induk (bentuk baris database)
  onSave: (row: ExperienceRow, id: string | null) => Promise<void>; // callback simpan: id null = tambah baru, id berisi = ubah; mengembalikan Promise
  onDelete: (id: string) => Promise<void>; // callback hapus berdasarkan id
  now?: Date; // tanggal acuan "sekarang" (opsional, untuk tes agar tanggal tetap)
  onEditingChange?: (open: boolean) => void; // callback ke induk: true saat form terbuka
}) {
  // useId: id unik stabil untuk instance editor ini (misalnya ":r1:"). Dipakai sebagai awalan id input (`${uid}-role`) supaya
  // label dan input terhubung dan tidak bentrok dengan editor lain di halaman yang sama.
  const uid = useId();
  // editing: formulir mana yang terbuka. Tipe `string | null` (gabungan tipe): null = hanya daftar, "new" = form tambah, selain itu
  // id item yang sedang diubah. Satu state kecil ini sekaligus menentukan JSX mana yang dirender.
  // null = list only, "new" = add form, otherwise the id being edited
  const [editing, setEditing] = useState<string | null>(null);
  // form: isian formulir (semua teks, karena nilai input HTML selalu teks). Nilai awalnya form kosong dari lib; `useState<T>(...)`
  // memberi tahu kompiler tipe isi state. errors: pesan galat per kolom (`FieldErrors<ExperienceForm>` = objek kolom -> pesan).
  // formError: galat umum di bawah form. saving: sedang menunggu onSave. busyId: id item yang sedang dihapus (untuk ikon berputar).
  const [form, setForm] = useState<ExperienceForm>(emptyExperienceForm());
  const [errors, setErrors] = useState<FieldErrors<ExperienceForm>>({}); // galat per kolom (kolom jadi merah)
  const [formError, setFormError] = useState(""); // galat umum form ("" = tidak ada)
  const [saving, setSaving] = useState(false); // true saat simpan berjalan (tombol mati)
  const [busyId, setBusyId] = useState<string | null>(null); // id item yang sedang dihapus (spinner pada tombolnya)

  // useEffect(fungsi, [dependensi]) menjalankan `fungsi` SESUDAH tampilan digambar, lalu mengulanginya hanya bila ada nilai di
  // array dependensi yang berubah (dibandingkan dengan Object.is). Fungsi yang dikembalikan efek ("cleanup") dijalankan
  // sebelum efek berikutnya dan saat komponen dilepas.
  // Di sini: laporkan ke induk apakah formulir sedang terbuka (editing bukan null). Cleanup melaporkan false supaya induk tidak
  // mengira masih ada formulir terbuka sesudah komponen dilepas (misalnya pindah langkah). Saat `editing` berubah urutannya:
  // cleanup (false) lalu efek (nilai baru), jadi hasil akhirnya benar. `onEditingChange?.(...)` memanggil hanya bila prop ada.
  // `onEditingChange` ada di array dependensi; induk membungkusnya dengan useCallback supaya identitasnya stabil dan efek tidak
  // berulang di setiap render.
  // Kalau diubah: tanpa efek ini induk tidak tahu ada formulir terbuka, sehingga peringatan "simpan atau batalkan dulu"
  // (pindah langkah, tutup tab) tidak muncul dan ketikan bisa hilang.
  useEffect(() => {
    onEditingChange?.(editing !== null); // laporkan ke induk apakah form sedang terbuka
    return () => { // cleanup: dijalankan sebelum efek berikutnya dan saat komponen dilepas
      onEditingChange?.(false); // laporkan false agar induk tidak mengira form masih terbuka
    };
  }, [editing, onEditingChange]); // dependency: jalankan ulang bila editing atau callback berubah

  // open(id, f): membuka formulir. id = "new" untuk tambah atau id item untuk ubah; f = isian awal (form kosong atau hasil
  // experienceToForm). Sekaligus membersihkan galat lama. Fungsi biasa (bukan hook), dibuat ulang tiap render.
  const open = (id: string | null, f: ExperienceForm) => { setEditing(id); setForm(f); setErrors({}); setFormError(""); };
  // set(kolom, nilai): mengubah satu isian. Generic `<K extends keyof ExperienceForm>`: K adalah salah satu nama kolom form dan
  // `v` harus bertipe sama dengan kolom itu (set("is_current", true) boleh, set("is_current", "x") ditolak kompiler).
  // setForm(fungsi): bentuk fungsional, `p` = form sebelumnya; `{ ...p, [k]: v }` menyalin semua kolom lalu menimpa satu kolom
  // (`[k]` = nama properti dari variabel). Bentuk ini aman bila ada beberapa pembaruan beruntun karena selalu bertolak dari
  // nilai terbaru.
  const set = <K extends keyof ExperienceForm>(k: K, v: ExperienceForm[K]) => setForm((p) => ({ ...p, [k]: v }));

  /**
   * submit: dijalankan saat form dikirim (dilewatkan ke FormShell sebagai onSubmit).
   *
   * Nilai kembali: Promise<void> (fungsi async; `await` menjeda sampai Promise selesai tanpa membekukan halaman).
   * Langkah:
   * 1. validateExperience(form, now) mengembalikan `{ ok: true, row }` atau `{ ok: false, errors }`. Bila tidak ok: simpan
   *    pesan per kolom (errors, kolom jadi merah lewat aria-invalid), tampilkan galat umum, lalu keluar (tidak ada panggilan
   *    ke database).
   * 2. setSaving(true) dan bersihkan galat umum lama.
   * 3. `await onSave(res.row, editing === "new" ? null : editing)`: id null untuk tambah baru, id item untuk ubah.
   * 4. Sukses: setEditing(null) menutup formulir; daftar diperbarui oleh induk lewat props `items`.
   * 5. Gagal (induk melempar galat): catch memanggil saveFailureMessage(e), formulir tetap terbuka dengan isian yang sama.
   * 6. finally: setSaving(false) selalu dijalankan.
   * Efek samping: memanggil onSave (tulis ke Supabase lewat induk); mengubah state.
   *
   * Kalau diubah: menukar urutan ke "setEditing(null) lalu await onSave" menutup form sebelum tahu hasilnya, sehingga
   * kegagalan simpan tidak terlihat dan isian hilang.
   */
  // Cara lain yang hasilnya sama: react-hook-form + zod (validasi deklaratif, tanpa state errors manual) atau .then().catch().finally() alih-alih try/catch/finally.
  const submit = async () => {
    const res = validateExperience(form, now); // validasi formulir; res.ok menentukan lanjut atau berhenti
    // Narrowing (penyempitan tipe): sesudah pemeriksaan `!res.ok`, kompiler tahu `res.errors` ada di dalam blok ini dan
    // `res.row` ada di luarnya.
    if (!res.ok) { setErrors(res.errors); setFormError("Periksa kolom yang ditandai merah."); return; }
    setSaving(true); setFormError(""); // tandai sedang menyimpan dan bersihkan galat umum lama
    try { // penyimpanan ke database lewat induk bisa gagal
      await onSave(res.row, editing === "new" ? null : editing); // id null = tambah baru, selain itu ubah; induk menulis ke Supabase
      setEditing(null); // sukses: tutup formulir
    // Dalam catch, `e` apa saja yang dilempar (`any` melonggarkan tipe). saveFailureMessage(e) memakai `e.message` bila berupa
    // teks, selain itu pesan umum "Belum tersimpan. Koneksimu mungkin terputus...".
    } catch (e: any) {
      setFormError(saveFailureMessage(e)); // gagal: tampilkan pesan ramah, formulir tetap terbuka
    } finally { setSaving(false); } // selalu jalan: lepas penanda menyimpan
  };

  // remove(id): hapus satu item. busyId menandai item itu agar tombolnya menampilkan ikon berputar dan nonaktif. try/finally
  // memastikan busyId dibersihkan walau onDelete melempar galat. Tidak ada catch di sini; induk (profile.tsx) menampilkan toast
  // bila penghapusan gagal. Kalau diubah: tanpa finally, tombol hapus bisa tertahan nonaktif selamanya setelah galat.
  const remove = async (id: string) => {
    setBusyId(id); // tandai item yang sedang dihapus
    try { await onDelete(id); } finally { setBusyId(null); } // hapus lewat induk; finally melepas penanda sibuk walau galat
  };

  // sorted: salinan items yang diurutkan untuk tampilan (tanggal mulai terbaru dulu; pekerjaan "saat ini" di atas yang sudah
  // selesai bila tanggal mulainya sama). Dihitung tiap render, bukan disimpan di state; `items` asli tidak diubah (lib memakai
  // `[...items].sort`).
  const sorted = sortExperiences(items);

  // TAMPILAN (JSX). Komentar tidak boleh ditaruh di dalam markup JSX, jadi peta strukturnya di sini. Akar: <div class="space-y-3">.
  // 1. EmptyState (ikon Briefcase) bila `sorted` kosong DAN tidak sedang ada formulir terbuka (`sorted.length === 0 &&
  //    editing === null && (...)`).
  // 2. `sorted.map((exp, i) => ...)`: satu kartu per pengalaman. Item yang sedang diubah (editing === exp.id) dilewati dengan
  //    `return null` karena formulirnya dirender di bawah daftar. `key={exp.id}` = identitas stabil tiap kartu untuk React.
  //    Atribut `style={{ animation: ... }}` (kurung kurawal ganda: ekspresi JSX berisi objek) memutar animasi `fadeInUp` yang
  //    didefinisikan di src/styles.css, tertunda `i * 0.05` detik per kartu sehingga muncul berurutan. Isi kartu: ikon gedung,
  //    posisi (role_title) dan perusahaan, lencana "Saat ini" atau "Selesai" (dari is_current), tombol pensil (open) dan
  //    DeleteButton; baris info (rentang bulan-tahun lewat formatMonthYear, lencana "Hanya tahun" bila catatan menandainya,
  //    model kerja dan jenis pekerjaan lewat labelOf); deskripsi (whitespace pre-line mempertahankan baris baru); daftar
  //    pencapaian dengan ikon bintang; kapsul skill yang dipakai.
  // 3. Bagian bawah: bila editing tidak null, FormShell berisi grid dua kolom Field (posisi, perusahaan, jenis pekerjaan
  //    <select>, model kerja <select>, bulan mulai dan selesai bertipe month yang bernilai "YYYY-MM"; kolom selesai dimatikan
  //    dan dikosongkan bila is_current), dua kotak centang (masih bekerja; hanya ingat tahunnya), lalu Field deskripsi,
  //    pencapaian (satu per baris), dan skill (pisahkan koma). Bila editing null: tombol "Tambah Pengalaman Kerja".
  // Setiap input adalah controlled input: `value={form.x}` dan `onChange={(e) => set("x", e.target.value)}`. `aria-invalid`
  // memicu garis merah (lihat inputCls); `maxLength={LIMITS.name}` membatasi ketikan sama dengan batas validasi.
  return (
    <div className="space-y-3">
      {/* EmptyState bila belum ada pengalaman dan form sedang tertutup. */}
      {sorted.length === 0 && editing === null && (
        <EmptyState
          icon={Briefcase}
          title="Belum ada pengalaman kerja"
          hint="Draf lamaran memakai maksimal tiga pengalaman terbaru. Bila belum pernah bekerja, kamu boleh melewati langkah ini, atau tambahkan magang atau kerja paruh waktu."
        />
      )}

      {/* Satu kartu per pengalaman (sorted.map); item yang sedang diubah dilewati karena formulirnya tampil di bawah. */}
      {sorted.map((exp, i) => {
        // Item yang sedang diubah tidak digambar sebagai kartu (formulirnya ada di bawah daftar).
        if (editing === exp.id) return null;
        // Kolom jsonb dari database bisa berupa array teks, array objek { title, detail }, atau string JSON; normalize* meratakannya
        // menjadi array teks supaya aman dirender (objek mentah sebagai anak elemen membuat React error).
        const achievements = normalizeAchievements(exp.achievements); // pencapaian sebagai daftar teks bersih
        const skills = normalizeStringList(exp.skills_used); // skill yang dipakai sebagai daftar string bersih
        return ( // kembalikan kartu satu pengalaman
          <div key={exp.id} className="rounded-xl border-2 border-black/[8%] bg-black/[2%] p-4 hover:border-[#0A5BE0]/30 transition-all duration-300" style={{ animation: `fadeInUp 0.4s ease-out ${i * 0.05}s both` }}>
            {/* Baris atas kartu: ikon, posisi, perusahaan, lencana, dan tombol aksi. */}
            <div className="flex items-start justify-between gap-2">
              {/* Kiri: ikon dan teks posisi serta perusahaan. */}
              <div className="flex items-center gap-3 min-w-0">
                {/* Ikon gedung dalam kotak biru muda. */}
                <div className="h-10 w-10 rounded-lg bg-[#0A5BE0]/10 text-[#0A5BE0] grid place-items-center shrink-0"><Building2 className="h-5 w-5" /></div>
                {/* Teks posisi dan perusahaan (min-w-0 agar truncate bekerja). */}
                <div className="min-w-0">
                  {/* Nama posisi. */}
                  <p className="text-sm font-semibold truncate">{exp.role_title}</p>
                  {/* Nama perusahaan. */}
                  <p className="text-xs text-muted-foreground truncate">{exp.company_name}</p>
                </div>
              </div>
              {/* Kanan: lencana status dan tombol aksi. */}
              <div className="flex items-center gap-1 shrink-0">
                {/* Lencana: hijau "Saat ini" bila is_current, abu "Selesai" bila tidak. */}
                <span className={`text-xs px-2 py-1 rounded-full font-medium ${exp.is_current ? "bg-green-100 text-green-700" : "bg-black/[5%] text-muted-foreground"}`}>{exp.is_current ? "Saat ini" : "Selesai"}</span>
                {/* Tombol pensil: open() mengisi form dengan data pengalaman ini. */}
                <button type="button" onClick={() => open(exp.id, experienceToForm(exp))} aria-label={`Ubah pengalaman ${exp.role_title}`} title="Ubah" className="h-7 w-7 rounded-md grid place-items-center text-muted-foreground hover:text-[#0A5BE0] hover:bg-[#0A5BE0]/10"><Pencil className="h-3.5 w-3.5" /></button>
                {/* Tombol hapus dua langkah; remove(id) memanggil onDelete. */}
                <DeleteButton onConfirm={() => remove(exp.id)} busy={busyId === exp.id} label={`Hapus pengalaman ${exp.role_title}`} />
              </div>
            </div>
            {/* Baris info: tanggal, lencana hanya tahun, model kerja, jenis pekerjaan. */}
            <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
              {/* Rentang tanggal mulai sampai selesai. */}
              <span className="inline-flex items-center gap-1"><Calendar className="h-3 w-3" /> {formatMonthYear(exp.start_date)} - {exp.is_current ? "Sekarang" : formatMonthYear(exp.end_date) || "-"}</span>
              {/* Lencana "Hanya tahun" bila catatan menandai bulan hanya perkiraan. */}
              {hasYearOnlyExperienceNote(exp.notes) && (
                <span className="inline-flex items-center rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
                  Hanya tahun (bulan perkiraan)
                </span>
              )}
              {/* Model kerja, hanya bila terisi. */}
              {exp.location_type && <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" /> {labelOf(LOCATION_TYPES, exp.location_type)}</span>}
              {/* Jenis pekerjaan, hanya bila terisi. */}
              {exp.employment_type && <span className="inline-flex items-center gap-1"><Layers className="h-3 w-3" /> {labelOf(EMPLOYMENT_TYPES, exp.employment_type)}</span>}
            </div>
            {/* Deskripsi, hanya bila ada. */}
            {exp.description && <p className="mt-2 text-xs text-muted-foreground leading-relaxed whitespace-pre-line">{exp.description}</p>}
            {/* Daftar pencapaian, hanya bila ada. */}
            {achievements.length > 0 && (
              <div className="mt-2 space-y-1">
                {/* Satu baris per pencapaian; key memakai indeks karena teks bisa kembar. */}
                {achievements.map((a, j) => (
                  <div key={j} className="flex items-start gap-1.5 text-xs"><Star className="h-3 w-3 mt-0.5 text-[#D2F801] shrink-0" /><span className="text-muted-foreground">{a}</span></div>
                ))}
              </div>
            )}
            {/* Kapsul skill yang dipakai, hanya bila ada. */}
            {skills.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {/* Satu kapsul per skill; key memakai teks skill. */}
                {skills.map((s) => <span key={s} className="text-xs px-2 py-0.5 rounded-md bg-black/[5%] text-muted-foreground">{s}</span>)}
              </div>
            )}
          </div>
        );
      })}

      {/* Bila editing tidak null tampil form, selain itu tombol Tambah. */}
      {editing !== null ? (
        <FormShell title={editing === "new" ? "Tambah pengalaman kerja" : "Ubah pengalaman kerja"} saving={saving} onCancel={() => setEditing(null)} onSubmit={submit} error={formError}>
          {/* Grid dua kolom (satu kolom di layar sempit). */}
          <div className="grid gap-4 sm:grid-cols-2">
            {/* Kolom Posisi. Controlled input: value dari state form, onChange memanggil set(). Cara lain: input tak terkontrol dengan ref atau FormData. Kalau diubah: value tanpa onChange membuat input terkunci (tidak bisa diketik). */}
            <Field label="Posisi" htmlFor={`${uid}-role`} error={errors.role_title}>
              {/* Input teks posisi; aria-invalid memicu garis merah; maxLength sama dengan batas validasi. */}
              <input id={`${uid}-role`} className={inputCls} aria-invalid={!!errors.role_title} maxLength={LIMITS.name} value={form.role_title} onChange={(e) => set("role_title", e.target.value)} placeholder="Contoh: Staf Administrasi" />
            </Field>
            {/* Kolom Perusahaan. */}
            <Field label="Perusahaan" htmlFor={`${uid}-company`} error={errors.company_name}>
              {/* Input teks perusahaan. */}
              <input id={`${uid}-company`} className={inputCls} aria-invalid={!!errors.company_name} maxLength={LIMITS.name} value={form.company_name} onChange={(e) => set("company_name", e.target.value)} placeholder="Contoh: PT Maju Jaya" />
            </Field>
            {/* Kolom jenis pekerjaan. */}
            <Field label="Jenis pekerjaan" htmlFor={`${uid}-etype`} error={errors.employment_type}>
              {/* Dropdown jenis pekerjaan. */}
              <select id={`${uid}-etype`} className={inputCls} value={form.employment_type} onChange={(e) => set("employment_type", e.target.value)}>
                {/* Satu opsi per jenis pekerjaan. */}
                {EMPLOYMENT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </Field>
            {/* Kolom model kerja. */}
            <Field label="Model kerja" htmlFor={`${uid}-ltype`} error={errors.location_type}>
              {/* Dropdown model kerja. */}
              <select id={`${uid}-ltype`} className={inputCls} value={form.location_type} onChange={(e) => set("location_type", e.target.value)}>
                {/* Satu opsi per model kerja. */}
                {LOCATION_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </Field>
            {/* Kolom bulan mulai. */}
            <Field label="Mulai" htmlFor={`${uid}-start`} error={errors.start_date}>
              {/* Input bertipe month (nilai "YYYY-MM"). */}
              <input id={`${uid}-start`} type="month" className={inputCls} aria-invalid={!!errors.start_date} value={form.start_date} onChange={(e) => set("start_date", e.target.value)} />
            </Field>
            {/* Kolom bulan selesai. */}
            <Field label="Selesai" htmlFor={`${uid}-end`} error={errors.end_date}>
              {/* Input bulan selesai; mati dan dikosongkan bila masih bekerja. */}
              <input id={`${uid}-end`} type="month" className={`${inputCls} disabled:opacity-50`} aria-invalid={!!errors.end_date} disabled={form.is_current} value={form.is_current ? "" : form.end_date} onChange={(e) => set("end_date", e.target.value)} />
            </Field>
          </div>
          {/* Kotak centang "Masih bekerja di sini" (is_current). */}
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            {/* Checkbox is_current; set() memperbarui state. */}
            <input type="checkbox" checked={form.is_current} onChange={(e) => set("is_current", e.target.checked)} className="h-4 w-4 accent-[#0A5BE0]" />
            Masih bekerja di sini
          </label>
          {/* Kotak centang "Hanya ingat tahunnya" (year_only). */}
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            {/* Checkbox year_only (atribut dijelaskan: checked dari state, onChange memanggil set). */}
            <input
              type="checkbox"
              checked={form.year_only === true}
              onChange={(e) => set("year_only", e.target.checked)}
              className="h-4 w-4 accent-[#0A5BE0]"
            />
            Hanya ingat tahunnya (bulan mulai atau selesai belum pasti)
          </label>
          {/* Kolom Deskripsi dengan penghitung karakter sebagai petunjuk. */}
          <Field label="Deskripsi" htmlFor={`${uid}-desc`} error={errors.description} hint={`${form.description.trim().length}/${LIMITS.longText}. Tulis tugas utama dengan fakta yang benar; draf AI hanya boleh memakai fakta dari profilmu.`}>
            {/* Textarea deskripsi. */}
            <textarea id={`${uid}-desc`} rows={3} className={textareaCls} aria-invalid={!!errors.description} value={form.description} onChange={(e) => set("description", e.target.value)} placeholder="Tugas dan tanggung jawab utama" />
          </Field>
          {/* Kolom Pencapaian, satu per baris. */}
          <Field label="Pencapaian (satu per baris)" htmlFor={`${uid}-ach`} error={errors.achievements} hint="Opsional. Tulis hanya yang benar-benar terjadi.">
            {/* Textarea pencapaian. */}
            <textarea id={`${uid}-ach`} rows={3} className={textareaCls} aria-invalid={!!errors.achievements} value={form.achievements} onChange={(e) => set("achievements", e.target.value)} />
          </Field>
          {/* Kolom Skill yang dipakai, dipisah koma. */}
          <Field label="Skill yang dipakai (pisahkan dengan koma)" htmlFor={`${uid}-skills`} error={errors.skills_used}>
            {/* Input skill yang dipakai. */}
            <input id={`${uid}-skills`} className={inputCls} aria-invalid={!!errors.skills_used} value={form.skills_used} onChange={(e) => set("skills_used", e.target.value)} placeholder="Excel, Komunikasi, SQL" />
          </Field>
        </FormShell>
      ) : (
        <button type="button" onClick={() => open("new", emptyExperienceForm())} className={dashedBtn}><Plus className="h-4 w-4" /> Tambah Pengalaman Kerja</button>
      )}
    </div>
  );
}

// ================================================================================================
// Education
// ================================================================================================

/**
 * EducationEditor: editor daftar pendidikan (tabel `education`). Dipakai di langkah 3 halaman Profil. Pola, props, dan
 * state sama dengan ExperienceEditor (lihat penjelasannya di sana: onSave id null = tambah, onEditingChange, now untuk tes).
 *
 * Perbedaan: validator validateEducation, pengurut sortEducation (menurut tahun masuk, terbaru dulu), dan isian berbeda:
 * institusi, jenjang (input dengan <datalist> saran S1, S2, dst. yang tetap boleh diketik bebas), jurusan, tahun masuk,
 * tahun lulus (dimatikan bila "Masih menempuh"), IPK dan skala IPK (opsional, boleh koma desimal "3,75"), keterangan.
 * Nilai kembali: JSX daftar kartu + formulir atau tombol "Tambah Pendidikan".
 *
 * Kalau diubah: ganti `sortEducation` mengubah urutan tampil saja; ganti validateEducation mengubah aturan yang mencegah
 * tahun tidak masuk akal tersimpan.
 */
export function EducationEditor({ items, onSave, onDelete, now, onEditingChange }: {
  items: any[]; // daftar pendidikan dari induk
  onSave: (row: EducationRow, id: string | null) => Promise<void>; // callback simpan: id null = tambah baru
  onDelete: (id: string) => Promise<void>; // callback hapus berdasarkan id
  now?: Date; // tanggal acuan opsional
  onEditingChange?: (open: boolean) => void; // callback ke induk: true saat form terbuka
}) {
  // Pola state yang sama dengan ExperienceEditor: uid (id unik), editing (null, "new", atau id item), form, errors, formError,
  // saving, busyId. Lihat penjelasan di ExperienceEditor.
  const uid = useId();
  const [editing, setEditing] = useState<string | null>(null); // id yang sedang diedit: null = tutup, "new" = tambah, selain itu id item
  const [form, setForm] = useState<EducationForm>(emptyEducationForm()); // isian formulir (semua berupa string)
  const [errors, setErrors] = useState<FieldErrors<EducationForm>>({}); // galat per kolom
  const [formError, setFormError] = useState(""); // galat umum form
  const [saving, setSaving] = useState(false); // true saat simpan berjalan
  const [busyId, setBusyId] = useState<string | null>(null); // id item yang sedang dihapus

  // Efek lapor ke induk apakah formulir terbuka (sama dengan ExperienceEditor; cleanup melapor false saat dilepas).
  useEffect(() => {
    onEditingChange?.(editing !== null); // laporkan ke induk apakah form terbuka
    return () => { // cleanup efek
      onEditingChange?.(false); // laporkan false saat dilepas
    };
  }, [editing, onEditingChange]); // dependency: editing dan callback

  // open(id, f) membuka formulir ("new" atau id item) dengan isian awal f dan membersihkan galat. set(kolom, nilai) mengubah satu
  // isian (generic K = nama kolom EducationForm). Keduanya identik dengan ExperienceEditor.
  const open = (id: string | null, f: EducationForm) => { setEditing(id); setForm(f); setErrors({}); setFormError(""); };
  const set = <K extends keyof EducationForm>(k: K, v: EducationForm[K]) => setForm((p) => ({ ...p, [k]: v })); // mengubah satu kolom form tanpa menimpa kolom lain

  // submit: validateEducation(form, now) -> bila gagal tampilkan galat per kolom dan berhenti; bila lolos await onSave(row, id
  // atau null) lalu tutup formulir; kegagalan memunculkan saveFailureMessage dan formulir tetap terbuka. `now` dipakai validator
  // untuk membatasi tahun: tahun masuk antara 1950 dan tahun ini; tahun lulus (dicek bila bukan "Masih menempuh") paling jauh 8
  // tahun ke depan dan tidak boleh sebelum tahun masuk. Bila IPK diisi dan skala dikosongkan, skala dianggap 4.
  const submit = async () => {
    const res = validateEducation(form, now); // validasi formulir pendidikan
    if (!res.ok) { setErrors(res.errors); setFormError("Periksa kolom yang ditandai merah."); return; } // tidak valid: simpan galat per kolom dan berhenti
    setSaving(true); setFormError(""); // tandai menyimpan dan bersihkan galat umum
    try { // penyimpanan bisa gagal
      await onSave(res.row, editing === "new" ? null : editing); // id null = tambah baru, selain itu ubah
      setEditing(null); // sukses: tutup formulir
    } catch (e: any) { // galat dari induk
      setFormError(saveFailureMessage(e)); // tampilkan pesan ramah; form tetap terbuka
    } finally { setSaving(false); } // selalu jalan: lepas penanda menyimpan
  };

  // remove(id): tandai item sibuk, panggil onDelete, bersihkan penanda di finally (sama dengan ExperienceEditor).
  const remove = async (id: string) => {
    setBusyId(id); // tandai item yang sedang dihapus
    try { await onDelete(id); } finally { setBusyId(null); } // hapus lewat induk; finally melepas penanda
  };

  // Daftar tampil, diurutkan menurut tahun masuk terbaru dulu (sortEducation mengembalikan salinan).
  const sorted = sortEducation(items);

  // TAMPILAN (JSX): EmptyState (ikon GraduationCap) bila kosong; satu kartu per pendidikan (institusi tebal, "jenjang · jurusan"
  // di bawahnya dengan template literal kondisional; rentang `edu.start_year ?? "-"` sampai `Sekarang` bila is_current atau
  // tahun lulus; IPK ditampilkan hanya bila `edu.gpa != null` (`!= null` menangkap null maupun undefined) dengan skala `edu.max_gpa
  // ?? 4`; keterangan); item yang sedang diubah dilewati. Di bawah: FormShell dengan grid dua kolom (institusi memakai dua
  // kolom lewat `sm:col-span-2`; jenjang dengan <datalist>; `inputMode="numeric"` memunculkan papan angka di ponsel;
  // `inputMode="decimal"` untuk IPK), kotak centang "Masih menempuh" (mematikan dan mengosongkan tahun lulus), dan keterangan;
  // atau tombol "Tambah Pendidikan".
  return (
    <div className="space-y-3">
      {/* EmptyState bila belum ada pendidikan dan form tertutup. */}
      {sorted.length === 0 && editing === null && (
        <EmptyState icon={GraduationCap} title="Belum ada riwayat pendidikan" hint="Tambahkan pendidikan terakhirmu, misalnya S1 atau SMK. Riwayat pendidikan dipakai pada CV hasil AI." />
      )}

      {/* Satu kartu per riwayat pendidikan; yang sedang diubah dilewati. */}
      {sorted.map((edu, i) => {
        // Item yang sedang diubah tidak digambar sebagai kartu.
        if (editing === edu.id) return null;
        return ( // kembalikan kartu satu pendidikan
          <div key={edu.id} className="rounded-xl border-2 border-black/[8%] bg-black/[2%] p-4 hover:border-[#0A5BE0]/30 transition-all duration-300" style={{ animation: `fadeInUp 0.4s ease-out ${i * 0.05}s both` }}>
            {/* Baris atas kartu: ikon, institusi, jenjang, dan tombol aksi. */}
            <div className="flex items-start justify-between gap-2">
              {/* Kiri: ikon dan teks. */}
              <div className="flex items-center gap-3 min-w-0">
                {/* Ikon topi wisuda. */}
                <div className="h-10 w-10 rounded-lg bg-amber-100 text-amber-700 grid place-items-center shrink-0"><GraduationCap className="h-5 w-5" /></div>
                {/* Teks institusi dan jenjang. */}
                <div className="min-w-0">
                  {/* Nama institusi. */}
                  <p className="text-sm font-semibold truncate">{edu.institution}</p>
                  {/* Jenjang dan jurusan. */}
                  <p className="text-xs text-muted-foreground truncate">{edu.degree}{edu.field_of_study ? ` · ${edu.field_of_study}` : ""}</p>
                </div>
              </div>
              {/* Kanan: tombol aksi. */}
              <div className="flex items-center gap-1 shrink-0">
                {/* Tombol pensil: open() mengisi form dengan data pendidikan ini. */}
                <button type="button" onClick={() => open(edu.id, educationToForm(edu))} aria-label={`Ubah pendidikan ${edu.institution}`} title="Ubah" className="h-7 w-7 rounded-md grid place-items-center text-muted-foreground hover:text-[#0A5BE0] hover:bg-[#0A5BE0]/10"><Pencil className="h-3.5 w-3.5" /></button>
                {/* Tombol hapus dua langkah. */}
                <DeleteButton onConfirm={() => remove(edu.id)} busy={busyId === edu.id} label={`Hapus pendidikan ${edu.institution}`} />
              </div>
            </div>
            {/* Baris info tahun dan IPK. */}
            <div className="mt-2 flex gap-3 text-xs text-muted-foreground">
              {/* Tahun masuk sampai lulus, atau "Sekarang" bila masih menempuh. */}
              <span>{edu.start_year ?? "-"} - {edu.is_current ? "Sekarang" : edu.end_year ?? "-"}</span>
              {/* IPK dan skalanya (bawaan 4), hanya bila IPK terisi. */}
              {edu.gpa != null && <span className="font-mono">IPK: {edu.gpa}/{edu.max_gpa ?? 4}</span>}
            </div>
            {/* Keterangan, hanya bila ada. */}
            {edu.description && <p className="mt-2 text-xs text-muted-foreground leading-relaxed whitespace-pre-line">{edu.description}</p>}
          </div>
        );
      })}

      {/* Bila editing tidak null tampil form, selain itu tombol Tambah. */}
      {editing !== null ? (
        <FormShell title={editing === "new" ? "Tambah pendidikan" : "Ubah pendidikan"} saving={saving} onCancel={() => setEditing(null)} onSubmit={submit} error={formError}>
          {/* Grid dua kolom. */}
          <div className="grid gap-4 sm:grid-cols-2">
            {/* Kolom institusi melebar dua kolom. */}
            <div className="sm:col-span-2">
              {/* Kolom Institusi. */}
              <Field label="Institusi" htmlFor={`${uid}-inst`} error={errors.institution}>
                {/* Input institusi. */}
                <input id={`${uid}-inst`} className={inputCls} aria-invalid={!!errors.institution} maxLength={LIMITS.name} value={form.institution} onChange={(e) => set("institution", e.target.value)} placeholder="Contoh: Universitas Kristen Duta Wacana" />
              </Field>
            </div>
            {/* Kolom Jenjang. */}
            <Field label="Jenjang" htmlFor={`${uid}-degree`} error={errors.degree}>
              {/* Input jenjang dengan saran dari datalist. */}
              <input id={`${uid}-degree`} list={`${uid}-degrees`} className={inputCls} aria-invalid={!!errors.degree} maxLength={LIMITS.shortText} value={form.degree} onChange={(e) => set("degree", e.target.value)} placeholder="S1" />
              {/* Daftar saran jenjang (datalist) yang dipakai input di atas. */}
              <datalist id={`${uid}-degrees`}>{DEGREE_SUGGESTIONS.map((d) => <option key={d} value={d} />)}</datalist>
            </Field>
            {/* Kolom Jurusan. */}
            <Field label="Jurusan" htmlFor={`${uid}-field`} error={errors.field_of_study}>
              {/* Input jurusan. */}
              <input id={`${uid}-field`} className={inputCls} aria-invalid={!!errors.field_of_study} maxLength={LIMITS.shortText} value={form.field_of_study} onChange={(e) => set("field_of_study", e.target.value)} placeholder="Contoh: Sistem Informasi" />
            </Field>
            {/* Kolom tahun masuk. */}
            <Field label="Tahun masuk" htmlFor={`${uid}-sy`} error={errors.start_year}>
              {/* Input angka tahun masuk (4 digit). */}
              <input id={`${uid}-sy`} inputMode="numeric" className={inputCls} aria-invalid={!!errors.start_year} maxLength={4} value={form.start_year} onChange={(e) => set("start_year", e.target.value)} placeholder="2021" />
            </Field>
            {/* Kolom tahun lulus. */}
            <Field label="Tahun lulus" htmlFor={`${uid}-ey`} error={errors.end_year}>
              {/* Input tahun lulus; mati bila masih menempuh. */}
              <input id={`${uid}-ey`} inputMode="numeric" className={`${inputCls} disabled:opacity-50`} aria-invalid={!!errors.end_year} maxLength={4} disabled={form.is_current} value={form.is_current ? "" : form.end_year} onChange={(e) => set("end_year", e.target.value)} placeholder="2025" />
            </Field>
            {/* Kolom IPK. */}
            <Field label="IPK (opsional)" htmlFor={`${uid}-gpa`} error={errors.gpa}>
              {/* Input IPK desimal. */}
              <input id={`${uid}-gpa`} inputMode="decimal" className={inputCls} aria-invalid={!!errors.gpa} value={form.gpa} onChange={(e) => set("gpa", e.target.value)} placeholder="3,75" />
            </Field>
            {/* Kolom skala IPK. */}
            <Field label="Skala IPK" htmlFor={`${uid}-mgpa`} error={errors.max_gpa}>
              {/* Input skala IPK. */}
              <input id={`${uid}-mgpa`} inputMode="decimal" className={inputCls} aria-invalid={!!errors.max_gpa} value={form.max_gpa} onChange={(e) => set("max_gpa", e.target.value)} placeholder="4" />
            </Field>
          </div>
          {/* Kotak centang "Masih menempuh". */}
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            {/* Checkbox is_current. */}
            <input type="checkbox" checked={form.is_current} onChange={(e) => set("is_current", e.target.checked)} className="h-4 w-4 accent-[#0A5BE0]" />
            Masih menempuh
          </label>
          {/* Kolom keterangan. */}
          <Field label="Keterangan (opsional)" htmlFor={`${uid}-edesc`} error={errors.description}>
            {/* Textarea keterangan. */}
            <textarea id={`${uid}-edesc`} rows={2} className={textareaCls} aria-invalid={!!errors.description} value={form.description} onChange={(e) => set("description", e.target.value)} />
          </Field>
        </FormShell>
      ) : (
        <button type="button" onClick={() => open("new", emptyEducationForm())} className={dashedBtn}><GraduationCap className="h-4 w-4" /> Tambah Pendidikan</button>
      )}
    </div>
  );
}

// ================================================================================================
// Skills
// ================================================================================================

/**
 * SkillsEditor: editor daftar skill (tabel `user_skills`). Dipakai di langkah 3 halaman Profil. Polanya sama dengan editor
 * lain (lihat ExperienceEditor), dengan tiga perbedaan: (1) tidak ada prop `now` karena skill tidak punya tanggal;
 * (2) skill ditampilkan sebagai kapsul biru (daftar <ul> dengan <li> melengkung), bukan kartu, lengkap dengan angka tingkat
 * "n/5" dan tombol pensil serta DeleteButton varian "chip"; (3) validator butuh konteks daftar yang sudah ada untuk
 * mendeteksi nama ganda.
 *
 * Isian formulir: nama skill, kategori (select), tingkat 1 sampai 5 (select; nilai option berupa teks lewat String(l.value)
 * karena nilai elemen select selalu teks, validator mengubahnya jadi angka), lama memakai dalam tahun (opsional, desimal).
 * Nilai kembali: JSX kapsul skill + formulir atau tombol "Tambah Skill".
 *
 * Kalau diubah: bila konteks `existing` tidak diberikan ke validateSkill, nama skill yang sama (tanpa membedakan huruf besar
 * dan kecil) bisa tersimpan dua kali, dan batas jumlah skill tidak diperiksa.
 */
export function SkillsEditor({ items, onSave, onDelete, onEditingChange }: {
  items: any[]; // daftar skill dari induk
  onSave: (row: SkillRow, id: string | null) => Promise<void>; // callback simpan: id null = tambah baru
  onDelete: (id: string) => Promise<void>; // callback hapus berdasarkan id
  onEditingChange?: (open: boolean) => void; // callback ke induk: true saat form terbuka
}) {
  // State yang sama dengan editor lain: uid, editing, form, errors, formError, saving, busyId (lihat ExperienceEditor).
  const uid = useId();
  const [editing, setEditing] = useState<string | null>(null); // id yang sedang diedit
  const [form, setForm] = useState<SkillForm>(emptySkillForm()); // isian formulir skill
  const [errors, setErrors] = useState<FieldErrors<SkillForm>>({}); // galat per kolom
  const [formError, setFormError] = useState(""); // galat umum form
  const [saving, setSaving] = useState(false); // true saat simpan berjalan
  const [busyId, setBusyId] = useState<string | null>(null); // id item yang sedang dihapus

  // Efek lapor ke induk apakah formulir terbuka (sama dengan ExperienceEditor).
  useEffect(() => {
    onEditingChange?.(editing !== null); // laporkan ke induk apakah form terbuka
    return () => { // cleanup efek
      onEditingChange?.(false); // laporkan false saat dilepas
    };
  }, [editing, onEditingChange]); // dependency: editing dan callback

  // open dan set: identik dengan ExperienceEditor, hanya bertipe SkillForm.
  const open = (id: string | null, f: SkillForm) => { setEditing(id); setForm(f); setErrors({}); setFormError(""); };
  const set = <K extends keyof SkillForm>(k: K, v: SkillForm[K]) => setForm((p) => ({ ...p, [k]: v })); // mengubah satu kolom form tanpa menimpa kolom lain

  // submit: validateSkill(form, { existing: items, editingId }) memeriksa wajib isi, panjang, kategori dan tingkat valid, serta nama
  // ganda terhadap daftar yang ada. `editingId` = null saat tambah baru (maka batas jumlah skill diperiksa) atau id skill yang
  // sedang diubah (supaya tidak dianggap bentrok dengan dirinya sendiri). Selanjutnya sama dengan editor lain: bila gagal tampilkan
  // galat, bila lolos `await onSave(row, id atau null)` lalu tutup form; galat simpan memunculkan saveFailureMessage.
  const submit = async () => {
    const res = validateSkill(form, { existing: items, editingId: editing === "new" ? null : editing }); // validasi skill; existing dan editingId dipakai untuk menolak nama skill ganda
    if (!res.ok) { setErrors(res.errors); setFormError("Periksa kolom yang ditandai merah."); return; } // tidak valid: simpan galat per kolom dan berhenti
    setSaving(true); setFormError(""); // tandai menyimpan dan bersihkan galat umum
    try { // penyimpanan bisa gagal
      await onSave(res.row, editing === "new" ? null : editing); // id null = tambah baru, selain itu ubah
      setEditing(null); // sukses: tutup formulir
    } catch (e: any) { // galat dari induk
      setFormError(saveFailureMessage(e)); // tampilkan pesan ramah
    } finally { setSaving(false); } // selalu jalan: lepas penanda menyimpan
  };

  // remove(id): tandai sibuk, panggil onDelete, bersihkan di finally.
  const remove = async (id: string) => {
    setBusyId(id); // tandai item yang sedang dihapus
    try { await onDelete(id); } finally { setBusyId(null); } // hapus lewat induk; finally melepas penanda
  };

  // Urutan tampil: tingkat tertinggi dulu, lalu nama (sortSkills).
  const sorted = sortSkills(items);

  // TAMPILAN (JSX): EmptyState (ikon Wrench) bila kosong dan tidak ada form; bila ada skill, <ul> kapsul (`flex-wrap` agar turun
  // baris): tiap <li key={skill.id}> memuat nama, tingkat "n/5" (title menampilkan label tingkat dari PROFICIENCY_LEVELS), tombol
  // pensil (open) dan <DeleteButton variant="chip">. Di bawah: FormShell dengan nama (lebar dua kolom), kategori, tingkat, lama
  // memakai; atau tombol "Tambah Skill". Komentar JSX yang sudah ada di dalam markup menjelaskan konfirmasi di tempat.
  return (
    <div className="space-y-3">
      {/* EmptyState bila belum ada skill dan form tertutup. */}
      {sorted.length === 0 && editing === null && (
        <EmptyState icon={Wrench} title="Belum ada skill" hint="Draf lamaran memakai daftar skill ini. Tambahkan skill yang benar-benar kamu kuasai, misalnya Excel, Bahasa Inggris, atau Python." />
      )}

      {/* Daftar skill sebagai kapsul, hanya bila ada. */}
      {sorted.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {/* Satu kapsul per skill. */}
          {sorted.map((skill) => (
            <li key={skill.id} className="inline-flex items-center gap-1 text-xs pl-3 pr-1 py-1 rounded-full bg-[#0A5BE0] text-white font-medium">
              {/* Nama skill. */}
              <span>{skill.name}</span>
              {/* Tingkat kemahiran (angka); title menampilkan labelnya. */}
              <span className="text-xs opacity-70" title={labelOf(PROFICIENCY_LEVELS, skill.proficiency_level)}>{skill.proficiency_level}/5</span>
              {/* Tombol pensil kecil: open() mengisi form dengan skill ini. */}
              <button type="button" onClick={() => open(skill.id, skillToForm(skill))} aria-label={`Ubah skill ${skill.name}`} title="Ubah" className="h-6 w-6 rounded-full grid place-items-center hover:bg-white/20"><Pencil className="h-3 w-3" /></button>
              {/* Konfirmasi di tempat ("Hapus" / "Batal"), sama seperti pendidikan dan pengalaman. */}
              <DeleteButton variant="chip" onConfirm={() => remove(skill.id)} busy={busyId === skill.id} label={`Hapus skill ${skill.name}`} />
            </li>
          ))}
        </ul>
      )}

      {/* Bila editing tidak null tampil form, selain itu tombol Tambah. */}
      {editing !== null ? (
        <FormShell title={editing === "new" ? "Tambah skill" : "Ubah skill"} saving={saving} onCancel={() => setEditing(null)} onSubmit={submit} error={formError}>
          {/* Grid dua kolom. */}
          <div className="grid gap-4 sm:grid-cols-2">
            {/* Kolom nama melebar dua kolom. */}
            <div className="sm:col-span-2">
              {/* Kolom Nama skill. */}
              <Field label="Nama skill" htmlFor={`${uid}-name`} error={errors.name}>
                {/* Input nama skill. */}
                <input id={`${uid}-name`} className={inputCls} aria-invalid={!!errors.name} maxLength={LIMITS.skillName} value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Contoh: Microsoft Excel" />
              </Field>
            </div>
            {/* Kolom Kategori. */}
            <Field label="Kategori" htmlFor={`${uid}-cat`} error={errors.category}>
              {/* Dropdown kategori. */}
              <select id={`${uid}-cat`} className={inputCls} value={form.category} onChange={(e) => set("category", e.target.value)}>
                {/* Satu opsi per kategori. */}
                {SKILL_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </Field>
            {/* Kolom Tingkat. */}
            <Field label="Tingkat" htmlFor={`${uid}-lvl`} error={errors.proficiency_level}>
              {/* Dropdown tingkat kemahiran. */}
              <select id={`${uid}-lvl`} className={inputCls} value={form.proficiency_level} onChange={(e) => set("proficiency_level", e.target.value)}>
                {/* Satu opsi per tingkat. */}
                {PROFICIENCY_LEVELS.map((l) => <option key={l.value} value={String(l.value)}>{l.value} - {l.label}</option>)}
              </select>
            </Field>
            {/* Kolom lama memakai (tahun). */}
            <Field label="Lama memakai, tahun (opsional)" htmlFor={`${uid}-yrs`} error={errors.years_experience}>
              {/* Input tahun pengalaman (desimal). */}
              <input id={`${uid}-yrs`} inputMode="decimal" className={inputCls} aria-invalid={!!errors.years_experience} value={form.years_experience} onChange={(e) => set("years_experience", e.target.value)} placeholder="2" />
            </Field>
          </div>
        </FormShell>
      ) : (
        <button type="button" onClick={() => open("new", emptySkillForm())} className="h-10 px-4 rounded-xl border-2 border-dashed border-black/[12%] text-sm text-muted-foreground hover:border-[#0A5BE0]/40 hover:text-[#0A5BE0] transition-all inline-flex items-center gap-2"><Plus className="h-4 w-4" /> Tambah Skill</button>
      )}
    </div>
  );
}

// ================================================================================================
// Achievements: penghargaan dan publikasi
// ================================================================================================

/**
 * AchievementEditor: editor daftar penghargaan dan publikasi (tabel `achievements`). Dipakai di langkah 3 halaman Profil.
 * Pola, props, dan state sama dengan ExperienceEditor (onSave dengan id null untuk tambah, onEditingChange, now untuk tes).
 *
 * Perbedaan: validateAchievementForm, sortAchievements (yang diunggulkan dulu, lalu tanggal terbaru, tanpa tanggal paling
 * akhir, lalu judul), dan teks kartu dari achievementDetails (dipakai bersama pratinjau CV supaya tampilannya tidak
 * berbeda): `meta` = jenis, penyelenggara, dan bulan tahun dipisah " · ", `description` = keterangan. Isian: judul, jenis
 * (Penghargaan, Publikasi, Lainnya), penyelenggara atau penerbit, bulan dan tahun (semuanya opsional kecuali judul), deskripsi.
 * Nilai kembali: JSX daftar kartu + formulir atau tombol "Tambah Penghargaan atau Publikasi".
 *
 * Kalau diubah: menukar achievementDetails dengan teks buatan sendiri membuat daftar di profil berbeda dengan pratinjau CV.
 */
export function AchievementEditor({ items, onSave, onDelete, now, onEditingChange }: {
  items: any[]; // daftar penghargaan dari induk
  onSave: (row: AchievementRow, id: string | null) => Promise<void>; // callback simpan: id null = tambah baru
  onDelete: (id: string) => Promise<void>; // callback hapus berdasarkan id
  now?: Date; // tanggal acuan opsional
  onEditingChange?: (open: boolean) => void; // callback ke induk: true saat form terbuka
}) {
  // State yang sama dengan editor lain: uid, editing, form, errors, formError, saving, busyId (lihat ExperienceEditor).
  const uid = useId();
  const [editing, setEditing] = useState<string | null>(null); // id yang sedang diedit
  const [form, setForm] = useState<AchievementForm>(emptyAchievementForm()); // isian formulir penghargaan
  const [errors, setErrors] = useState<FieldErrors<AchievementForm>>({}); // galat per kolom
  const [formError, setFormError] = useState(""); // galat umum form
  const [saving, setSaving] = useState(false); // true saat simpan berjalan
  const [busyId, setBusyId] = useState<string | null>(null); // id item yang sedang dihapus

  // Efek lapor ke induk apakah formulir terbuka (sama dengan ExperienceEditor).
  useEffect(() => {
    onEditingChange?.(editing !== null); // laporkan ke induk apakah form terbuka
    return () => { // cleanup efek
      onEditingChange?.(false); // laporkan false saat dilepas
    };
  }, [editing, onEditingChange]); // dependency: editing dan callback

  // open dan set: identik dengan ExperienceEditor, hanya bertipe AchievementForm.
  const open = (id: string | null, f: AchievementForm) => { setEditing(id); setForm(f); setErrors({}); setFormError(""); };
  const set = <K extends keyof AchievementForm>(k: K, v: AchievementForm[K]) => setForm((p) => ({ ...p, [k]: v })); // mengubah satu kolom form tanpa menimpa kolom lain

  // submit: validateAchievementForm(form, now) lalu pola yang sama (galat per kolom, atau await onSave dan tutup form; galat simpan
  // lewat saveFailureMessage). Catatan: pilihan jenis "Lainnya" pada baris lama tidak menimpa kategori aslinya (validator
  // mempertahankan nilai lama seperti "competition").
  const submit = async () => {
    const res = validateAchievementForm(form, now); // validasi formulir penghargaan
    if (!res.ok) { setErrors(res.errors); setFormError("Periksa kolom yang ditandai merah."); return; } // tidak valid: simpan galat per kolom dan berhenti
    setSaving(true); setFormError(""); // tandai menyimpan dan bersihkan galat umum
    try { // penyimpanan bisa gagal
      await onSave(res.row, editing === "new" ? null : editing); // id null = tambah baru, selain itu ubah
      setEditing(null); // sukses: tutup formulir
    } catch (e: any) { // galat dari induk
      setFormError(saveFailureMessage(e)); // tampilkan pesan ramah
    } finally { setSaving(false); } // selalu jalan: lepas penanda menyimpan
  };

  // remove(id): tandai sibuk, panggil onDelete, bersihkan di finally.
  const remove = async (id: string) => {
    setBusyId(id); // tandai item yang sedang dihapus
    try { await onDelete(id); } finally { setBusyId(null); } // hapus lewat induk; finally melepas penanda
  };

  // Urutan tampil: yang diunggulkan (is_featured) dulu, lalu tanggal terbaru, lalu judul (sortAchievements).
  const sorted = sortAchievements(items);

  // TAMPILAN (JSX): EmptyState (ikon Trophy) bila kosong dan tidak ada form; satu kartu per item (ikon piala ungu, judul, baris meta,
  // tombol pensil dan DeleteButton, lalu deskripsi bila ada); item yang sedang diubah dilewati. Di bawah: FormShell dengan judul
  // (lebar dua kolom), jenis (<select>), penyelenggara, bulan dan tahun (<input type="month">), dan deskripsi dengan penghitung
  // karakter `n/ACHIEVEMENT_DESCRIPTION_MAX`; atau tombol "Tambah Penghargaan atau Publikasi".
  return (
    <div className="space-y-3">
      {/* EmptyState bila belum ada penghargaan dan form tertutup. */}
      {sorted.length === 0 && editing === null && (
        <EmptyState icon={Trophy} title="Belum ada penghargaan atau publikasi" hint="Tambahkan penghargaan, juara lomba, atau publikasi yang benar-benar kamu raih. Draf lamaran boleh menyebutnya, tetapi hanya yang tercantum di sini." />
      )}

      {/* Satu kartu per penghargaan; yang sedang diubah dilewati. */}
      {sorted.map((a, i) => {
        // Item yang sedang diubah tidak digambar sebagai kartu.
        if (editing === a.id) return null;
        // Destructuring: achievementDetails(a) mengembalikan objek { meta, description }; keduanya diambil menjadi dua variabel.
        const { meta, description } = achievementDetails(a);
        return ( // kembalikan kartu satu penghargaan
          <div key={a.id} className="rounded-xl border-2 border-black/[8%] bg-black/[2%] p-4 hover:border-[#0A5BE0]/30 transition-all duration-300" style={{ animation: `fadeInUp 0.4s ease-out ${i * 0.05}s both` }}>
            {/* Baris atas kartu: ikon, judul, meta, dan tombol aksi. */}
            <div className="flex items-start justify-between gap-2">
              {/* Kiri: ikon dan teks. */}
              <div className="flex items-center gap-3 min-w-0">
                {/* Ikon piala. */}
                <div className="h-10 w-10 rounded-lg bg-purple-100 text-purple-700 grid place-items-center shrink-0"><Trophy className="h-5 w-5" /></div>
                {/* Teks judul dan meta. */}
                <div className="min-w-0">
                  {/* Judul penghargaan. */}
                  <p className="text-sm font-semibold truncate">{a.title}</p>
                  {/* Meta: jenis, penyelenggara, dan tanggal. */}
                  <p className="text-xs text-muted-foreground truncate">{meta}</p>
                </div>
              </div>
              {/* Kanan: tombol aksi. */}
              <div className="flex items-center gap-1 shrink-0">
                {/* Tombol pensil: open() mengisi form. */}
                <button type="button" onClick={() => open(a.id, achievementToForm(a))} aria-label={`Ubah penghargaan atau publikasi ${a.title}`} title="Ubah" className="h-7 w-7 rounded-md grid place-items-center text-muted-foreground hover:text-[#0A5BE0] hover:bg-[#0A5BE0]/10"><Pencil className="h-3.5 w-3.5" /></button>
                {/* Tombol hapus dua langkah. */}
                <DeleteButton onConfirm={() => remove(a.id)} busy={busyId === a.id} label={`Hapus penghargaan atau publikasi ${a.title}`} />
              </div>
            </div>
            {/* Deskripsi, hanya bila ada. */}
            {description && <p className="mt-2 text-xs text-muted-foreground leading-relaxed whitespace-pre-line">{description}</p>}
          </div>
        );
      })}

      {/* Bila editing tidak null tampil form, selain itu tombol Tambah. */}
      {editing !== null ? (
        <FormShell title={editing === "new" ? "Tambah penghargaan atau publikasi" : "Ubah penghargaan atau publikasi"} saving={saving} onCancel={() => setEditing(null)} onSubmit={submit} error={formError}>
          {/* Grid dua kolom. */}
          <div className="grid gap-4 sm:grid-cols-2">
            {/* Kolom judul melebar dua kolom. */}
            <div className="sm:col-span-2">
              {/* Kolom Judul. */}
              <Field label="Judul" htmlFor={`${uid}-title`} error={errors.title}>
                {/* Input judul. */}
                <input id={`${uid}-title`} className={inputCls} aria-invalid={!!errors.title} maxLength={ACHIEVEMENT_TITLE_MAX} value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="Contoh: Juara 1 Lomba Karya Tulis Ilmiah" />
              </Field>
            </div>
            {/* Kolom Jenis. */}
            <Field label="Jenis" htmlFor={`${uid}-cat`} error={errors.category}>
              {/* Dropdown jenis. */}
              <select id={`${uid}-cat`} className={inputCls} aria-invalid={!!errors.category} value={form.category} onChange={(e) => set("category", e.target.value)}>
                {/* Satu opsi per jenis. */}
                {ACHIEVEMENT_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </Field>
            {/* Kolom penyelenggara. */}
            <Field label="Penyelenggara atau penerbit (opsional)" htmlFor={`${uid}-issuer`} error={errors.issuer}>
              {/* Input penyelenggara. */}
              <input id={`${uid}-issuer`} className={inputCls} aria-invalid={!!errors.issuer} maxLength={ACHIEVEMENT_ISSUER_MAX} value={form.issuer} onChange={(e) => set("issuer", e.target.value)} placeholder="Contoh: Kemendikbudristek" />
            </Field>
            {/* Kolom bulan dan tahun. */}
            <Field label="Bulan dan tahun (opsional)" htmlFor={`${uid}-date`} error={errors.achievement_date}>
              {/* Input bulan. */}
              <input id={`${uid}-date`} type="month" className={inputCls} aria-invalid={!!errors.achievement_date} value={form.achievement_date} onChange={(e) => set("achievement_date", e.target.value)} />
            </Field>
          </div>
          {/* Kolom Deskripsi dengan penghitung. */}
          <Field label="Deskripsi (opsional)" htmlFor={`${uid}-adesc`} error={errors.description} hint={`${form.description.trim().length}/${ACHIEVEMENT_DESCRIPTION_MAX}. Tulis hanya yang benar-benar terjadi.`}>
            {/* Textarea deskripsi. */}
            <textarea id={`${uid}-adesc`} rows={3} className={textareaCls} aria-invalid={!!errors.description} value={form.description} onChange={(e) => set("description", e.target.value)} />
          </Field>
        </FormShell>
      ) : (
        <button type="button" onClick={() => open("new", emptyAchievementForm())} className={dashedBtn}><Trophy className="h-4 w-4" /> Tambah Penghargaan atau Publikasi</button>
      )}
    </div>
  );
}

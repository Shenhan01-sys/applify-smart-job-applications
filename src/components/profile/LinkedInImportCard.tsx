/*
 * ==========================================================================================================
 * LinkedInImportCard.tsx : kartu "Impor dari PDF LinkedIn" (juga jalur impor otomatis dari unggahan CV)
 * ==========================================================================================================
 *
 * PERAN FILE
 * Kartu di halaman Profil yang membaca sebuah PDF (PDF profil LinkedIn atau CV biasa) lewat backend + layanan AI,
 * menampilkan PRATINJAU isi profil di dalam dialog, dan HANYA menulis ke profil sesudah pengguna mencentang item lalu
 * menekan "Tambahkan ke profil". Ada dua pintu masuk ke alur yang sama:
 *   (1) pengguna memilih PDF langsung di kartu ini (sumber "card");
 *   (2) pengguna mengunggah CV di kartu CV (ResumeCard), lalu halaman Profil memanggil `startFromCv` lewat ref
 *       (sumber "cv"), jadi satu unggahan cukup untuk dua keperluan: lampiran CV dan isi profil.
 * Duplikat tidak pernah ditimpa: item yang sudah ada di profil ditandai "Sudah ada" dan tidak bisa dicentang.
 *
 * POSISI DI ALUR APPLIFY
 * Alur data:
 *   PDF -> automationApi.importLinkedInPdf -> ImportPreview (pratinjau dari server, belum ada yang ditulis)
 *       -> buildImportPlan(preview, profil yang sudah ada) -> ImportPlan (tiap item berstatus new/update/duplicate/invalid)
 *       -> pengguna mencentang -> selectionFromPlan -> commitLinkedInImport -> CommitResult
 *       -> summarizeCommit (toast) -> onImported (halaman Profil menyegarkan datanya)
 * Dipanggil oleh:
 *   - src/routes/profile.tsx : <LinkedInImportCard ref={importRef} secondary userId existing disabledReason
 *     onImported={handleImported} />. ResumeCard (komponen lokal di berkas profile.tsx itu) memanggil
 *     importRef.current?.startFromCv(file, consented) sesudah CV terunggah.
 * Memanggil:
 *   - src/services/automationApi.ts        : importLinkedInPdf = POST /api/profile/import/linkedin-pdf (PDF mentah di
 *                                            badan permintaan, wajib header persetujuan AI). Backend:
 *                                            backend/api/routes/profile-import.ts. Server hanya membaca dan membalas pratinjau.
 *   - src/lib/linkedinImport.ts            : logika murni (validasi berkas, rencana impor, pilihan, ringkasan hasil).
 *   - src/services/linkedinImportService.ts: commitLinkedInImport, menulis ke Supabase lewat profileService.
 *   - src/components/ui/dialog.tsx, checkbox.tsx : komponen UI siap pakai (shadcn/ui di atas Radix UI).
 *   - pustaka sonner (toast).
 *
 * ANALOGI LARAVEL
 * Mirip form unggah CV yang diproses Controller dalam mode "dry run": file dikirim, server mengembalikan JSON
 * pratinjau TANPA menyimpan apa pun; baru tombol konfirmasi memanggil store() untuk menyimpan. <Dialog> setara modal
 * Bootstrap. `existing` (isi profil saat ini) dipakai seperti pengecekan unique sebelum insert.
 *
 * KAMUS REACT SINGKAT (dijelaskan sekali di sini, detail di tempat pemakaian pertama)
 *   - Komponen : fungsi yang mengembalikan JSX (HTML di dalam JavaScript); mirip Blade component.
 *   - Props    : argumen komponen yang dilempar induk; mirip atribut/slot `<x-card :title="$t">`.
 *   - State    : variabel milik komponen (useState); bila berubah, fungsi komponen dipanggil lagi ("render ulang")
 *                dan layar diperbarui.
 *   - Hook     : fungsi berawalan `use`; hanya boleh dipanggil di tingkat atas komponen, urutan selalu sama.
 *   - Callback : fungsi yang dilempar sebagai props (di sini `onImported`) supaya anak bisa memberi tahu induk.
 *
 * DAFTAR ISI
 *   Props                  : tipe props kartu
 *   Phase                  : tahap impor (idle, reading, review, saving)
 *   ImportSource           : sumber impor ("card" atau "cv")
 *   LinkedInImportHandle   : "tangan" yang terlihat induk lewat ref (startFromCv)
 *   SECTIONS               : urutan seksi di dialog pratinjau
 *   btnBase                : kelas Tailwind dasar tombol
 *   LinkedInImportCard     : komponen utama (default export), dibungkus forwardRef
 *     - runImport          : satu putaran impor (validasi, kirim, rencana, pratinjau)
 *     - onPick             : penanganan pilih berkas di kartu
 *     - startFromCv        : pintu masuk dari kartu CV (lewat ref)
 *     - onConfirm          : menulis pilihan ke profil
 *   ReviewSection          : satu seksi daftar item (centang) di dialog
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa ada pratinjau? Kenapa tidak langsung disimpan ke profil?
 *   J: Isi PDF dibaca layanan AI sehingga bisa keliru. Server hanya mengembalikan pratinjau; penulisan baru terjadi
 *      sesudah pengguna memilih item. Item yang sudah ada ditandai "Sudah ada" dan profil yang terisi tidak ditimpa.
 *   T: Kenapa `active` memakai useRef, bukan useState?
 *   J: Sesuai komentar di kode: satu impor (satu panggilan AI) pada satu waktu. Ref berubah seketika, sedangkan state
 *      baru berubah pada render berikutnya, jadi dua pemicu dalam satu putaran render bisa sama-sama lolos bila
 *      memakai state.
 *   T: Kenapa ada kotak centang persetujuan layanan AI, dan apa yang terjadi bila tidak dicentang?
 *   J: Isi CV dikirim ke layanan AI. Tombol pilih berkas nonaktif sebelum dicentang, runImport menolak tanpa
 *      persetujuan, dan importLinkedInPdf melempar galat 400 ai_consent_required. Backend juga mewajibkan header
 *      persetujuan. Centang dikosongkan lagi tiap impor (setAiConsent(false) di onPick).
 *   T: Bagaimana bila sebagian item gagal ditulis?
 *   J: applyImport tidak berhenti di item yang gagal. summarizeCommit memberi status "partial" (toast peringatan) dan
 *      dialog ditutup bila ada yang tersimpan. Bila TIDAK ADA yang tersimpan ("failed"), dialog tetap terbuka supaya
 *      pilihan tidak hilang dan bisa dicoba lagi.
 */
// ---- IMPOR ----
// react = pustaka UI. Hook dan helper yang dipakai di file ini:
//   - forwardRef          : membungkus komponen supaya induk boleh memberi `ref` padanya (dipakai untuk startFromCv).
//   - useImperativeHandle : menentukan apa yang terlihat induk pada `ref.current`. Di sini bukan elemen HTML, tetapi
//                           objek buatan kita { startFromCv }.
//   - useRef              : kotak penyimpan nilai yang bertahan antar render; mengubahnya TIDAK memicu render ulang.
//   - useState            : variabel "state"; mengubahnya lewat setter memicu render ulang.
import { forwardRef, useImperativeHandle, useRef, useState } from "react";
// lucide-react = pustaka ikon SVG; tiap ikon adalah komponen React (<FileUp className="h-4 w-4" />).
import { FileUp, Loader2, AlertCircle, Info, ChevronDown } from "lucide-react";
// sonner = pustaka notifikasi "toast" (kotak kecil sementara di pojok layar). toast.error/info/success/warning
// menampilkan pesan, toast.loading menampilkan pesan yang bertahan dan mengembalikan id, toast.dismiss(id) menutupnya.
// Komponen <Toaster /> yang menggambarnya dipasang di src/routes/__root.tsx.
import { toast } from "sonner";
// Dialog = modal (kotak pop-up di atas halaman) dari src/components/ui/dialog.tsx, pembungkus Radix UI Dialog (pustaka
// komponen tanpa gaya yang sudah mengurus fokus keyboard, tombol Esc, dan aksesibilitas). Mirip modal Bootstrap.
// DialogContent = isi kotak; DialogHeader/Title/Description = bagian judul dan keterangan.
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
// Checkbox = kotak centang dari src/components/ui/checkbox.tsx (Radix UI). Callback-nya `onCheckedChange` memberi nilai
// true, false, atau "indeterminate", sehingga kode memakai `checked === true`.
import { Checkbox } from "@/components/ui/checkbox";
// describeError (src/lib/authErrors.ts): mengubah objek galat (Supabase, jaringan) menjadi kalimat bahasa Indonesia;
// bila tak dikenal dipakai `fallback` yang diberikan pemanggil.
import { describeError } from "@/lib/authErrors";
// automationApi (src/services/automationApi.ts) = klien HTTP ke backend Fastify. Di file ini dipakai untuk
// importLinkedInPdf. Mirip kelas Service yang membungkus pemanggilan API.
import { automationApi } from "@/services/automationApi";
// commitLinkedInImport, dipanggil dengan userId dan selection (src/services/linkedinImportService.ts): menulis pilihan pengguna ke Supabase
// (tabel profiles lewat upsert, dan pengalaman/pendidikan/sertifikasi/penghargaan/skill lewat profileService).
import { commitLinkedInImport } from "@/services/linkedinImportService";
// src/lib/linkedinImport.ts: fungsi MURNI (tanpa efek samping) dan teks untuk impor PDF. Tanpa akses jaringan
// sehingga bisa dites dengan `node --test`. Kelompok di bawah: konstanta teks, lalu fungsi, lalu tipe.
import {
  // Konstanta teks:
  //   CV_IMPORT_DIALOG_HINT / CV_IMPORT_DIALOG_TITLE = keterangan dan judul dialog bila sumbernya "cv"
  //   CV_IMPORT_READING = isi toast "sedang dibaca" untuk sumber "cv"
  //   CV_IMPORT_SKIPPED_BLOCKED / _BUSY / _NOT_PDF = alasan impor otomatis dari CV dilewati (toast info)
  //   AI_CV_CONSENT_TEXT = kalimat di samping kotak centang persetujuan AI
  //   LINKEDIN_PDF_CV_NOTE / LINKEDIN_PDF_HINT / LINKEDIN_PDF_PRIVACY = teks bantuan di kartu
  CV_IMPORT_DIALOG_HINT,
  CV_IMPORT_DIALOG_TITLE,
  CV_IMPORT_READING,
  CV_IMPORT_SKIPPED_BLOCKED,
  CV_IMPORT_SKIPPED_BUSY,
  CV_IMPORT_SKIPPED_NOT_PDF,
  AI_CV_CONSENT_TEXT,
  LINKEDIN_PDF_CV_NOTE,
  LINKEDIN_PDF_HINT,
  LINKEDIN_PDF_PRIVACY,
  // Fungsi:
  //   addedTotal(result)           : jumlah item yang benar-benar masuk (semua `added` + penghargaan yang dilengkapi)
  //   buildImportPlan(preview, existing) : menyusun rencana impor dan menandai tiap item new/update/duplicate/invalid
  //   countSelected(plan, selected): jumlah item terpilih yang boleh dicentang
  //   cvImportEligibility(file)    : apakah CV yang baru diunggah boleh dibaca otomatis (hanya PDF)
  //   defaultSelection(plan)       : himpunan kunci item yang tercentang bawaan (semua yang boleh dicentang)
  //   describeCvImportFailure(msg) : memberi awalan "CV tersimpan, tetapi ..." pada pesan galat
  //   describeLinkedInImportError(err) : kode galat server -> kalimat Indonesia
  //   hasPdfMagic(head)            : true bila teks diawali "%PDF" (penanda berkas PDF asli)
  //   isSelectable(item)           : true bila statusnya new atau update
  //   selectionFromPlan(plan, selected) : item baru yang dicentang -> ImportSelection siap tulis
  //   selectionSize(selection)     : jumlah baris yang akan ditulis
  //   setSectionSelection(plan, section, selected, on) : centang/kosongkan satu seksi
  //   summarizeCommit(result)      : { kind: success | partial | failed, message } untuk toast
  //   toggleItem(plan, key, selected)  : centang/lepas satu item
  //   validateLinkedInPdfFile(file): pemeriksaan cepat nama, jenis, dan ukuran (maksimal 5 MB) sebelum dikirim
  addedTotal,
  buildImportPlan,
  countSelected,
  cvImportEligibility,
  defaultSelection,
  describeCvImportFailure,
  describeLinkedInImportError,
  hasPdfMagic,
  isSelectable,
  selectionFromPlan,
  selectionSize,
  setSectionSelection,
  summarizeCommit,
  toggleItem,
  validateLinkedInPdfFile,
  // Tipe (hanya ada saat kompilasi; `type` di depan nama berarti impor ini dibuang dari JavaScript hasil build):
  //   CommitResult   = hasil penulisan { added, created, filled, failed, profilePatch }
  //   ExistingProfile= isi profil saat ini (dipakai untuk mendeteksi duplikat)
  //   ImportItem<Row>= satu item pratinjau { key, status, title, detail, notes, reason, row }
  //   ImportPlan     = rencana impor per seksi
  //   ImportPreview  = bentuk respons pratinjau dari server
  //   SectionKey     = salah satu nama seksi ("basic", "experiences", "education", "certifications", ...)
  type CommitResult,
  type ExistingProfile,
  type ImportItem,
  type ImportPlan,
  type ImportPreview,
  type SectionKey,
} from "@/lib/linkedinImport";

/**
 * Tipe props LinkedInImportCard (`interface` = kontrak bentuk objek di TypeScript; mirip @props di Blade, tetapi dicek).
 *   - userId         : id pengguna; dipakai saat menulis ke database (commitLinkedInImport).
 *   - secondary      : mode opsi kedua di bawah kartu CV: judul lebih kecil dan isi bisa dilipat. Tanda `?` = opsional.
 *   - existing       : isi profil saat ini; dasar pendeteksian duplikat di buildImportPlan.
 *   - disabledReason : bila terisi, impor dinonaktifkan dan alasannya ditampilkan (mis. profil belum termuat penuh).
 *   - onImported     : callback ke induk sesudah ada yang tersimpan; mengembalikan Promise atau tidak (`Promise<void> | void`).
 */
interface Props {
  userId: string;
  /** Opsi kedua di bawah kartu unggah CV: judul dan tampilan lebih ringkas, supaya tidak tumpang tindih dengan unggah CV. */
  secondary?: boolean;
  /** Isi profil saat ini, untuk mendeteksi duplikat. */
  existing: ExistingProfile;
  /** Terisi bila impor sebaiknya tidak dipakai dulu (mis. profil belum termuat penuh, duplikat tidak bisa dicek). */
  disabledReason?: string;
  /** Dipanggil sesudah ada yang tersimpan, untuk menyegarkan data di halaman. Boleh melempar galat. */
  onImported: (result: CommitResult) => Promise<void> | void;
}

/**
 * Tahap impor sebagai "mesin keadaan" sederhana. Tipe `"a" | "b"` (union literal) membatasi nilai hanya pada pilihan itu.
 * Alur normal:  idle -> reading (membaca PDF di server) -> review (dialog pratinjau terbuka) -> saving (menulis ke profil)
 *               -> idle (close). Dari reading atau saving bisa kembali ke idle/review bila gagal.
 */
type Phase = "idle" | "reading" | "review" | "saving";
// `source` memengaruhi judul dan keterangan dialog, label tombol Batal/Lewati, notifikasi, dan awalan pesan galat.
/** "card" = berkas dipilih di kartu ini; "cv" = CV yang baru diunggah di kartu CV untuk Dilampirkan (satu unggahan, satu impor). */
type ImportSource = "card" | "cv";

/**
 * "Tangan" yang diberikan komponen ini ke induknya lewat ref (lihat useImperativeHandle di bawah). Induk memegang
 * `useRef<LinkedInImportHandle>(null)` lalu memanggil `ref.current?.startFromCv(...)`. Ini jalur khusus: komponen anak
 * biasanya dikendalikan lewat props, tetapi di sini induk perlu MEMERINTAH anak untuk memulai pekerjaan.
 */
export interface LinkedInImportHandle {
  /**
   * Baca CV PDF yang baru saja diunggah dengan alur yang sama dengan kartu ini (layanan, rencana, pratinjau, centang).
   * Tidak ada yang ditulis sebelum pengguna menekan Tambahkan ke profil. Dilewati (dengan pesan singkat) bila bukan PDF,
   * profil belum termuat penuh, atau impor lain sedang berjalan, supaya satu unggahan tidak memanggil AI dua kali.
   */
  startFromCv(file: File, consented: boolean): Promise<void>;
}

/**
 * Urutan dan judul seksi di dialog pratinjau. `Array<{ key: SectionKey; title: string }>` = array objek bertipe jelas
 * (generic `Array<T>`). `key` menunjuk properti pada ImportPlan (plan[key]), `title` teks yang tampil.
 */
const SECTIONS: Array<{ key: SectionKey; title: string }> = [
  { key: "basic", title: "Profil dasar" },
  { key: "experiences", title: "Pengalaman kerja" },
  { key: "education", title: "Pendidikan" },
  { key: "certifications", title: "Sertifikasi" },
  { key: "achievements", title: "Penghargaan dan publikasi" },
  { key: "skills", title: "Skill dan bahasa" },
];

/**
 * Kelas Tailwind dasar untuk tombol (Tailwind = CSS utility class; tiap kelas satu aturan CSS).
 * min-h-11 = tinggi minimal 2,75rem (44px, ukuran sentuh yang nyaman), rounded-lg = sudut membulat, border-2,
 * inline-flex items-center justify-center gap-2 = isi (ikon + teks) berjajar di tengah, disabled:* = gaya saat nonaktif.
 */
const btnBase = "min-h-11 px-4 rounded-lg border-2 text-sm font-medium inline-flex items-center justify-center gap-2 transition disabled:opacity-60 disabled:cursor-not-allowed";

/*
 * LinkedInImportCard: komponen utama.
 *
 * Tujuan: mengelola seluruh siklus impor dari memilih PDF sampai menulis ke profil. forwardRef<LinkedInImportHandle, Props>
 * berarti: komponen ini menerima props bertipe Props DAN ref yang akan menampung objek bertipe LinkedInImportHandle.
 * `function LinkedInImportCard(...)` diberi nama (bukan fungsi anonim) supaya namanya tampil di alat pengembang React
 * (dugaan; alasan pastinya tidak tercatat di kode). `secondary = false` = nilai bawaan props.
 * Parameter: userId, secondary, existing, disabledReason, onImported (lihat Props), dan ref.
 * Nilai kembali: <section> berisi kartu dan dialog pratinjau.
 * Efek samping: panggilan jaringan ke backend (membaca PDF lewat AI), penulisan ke Supabase saat Tambahkan ke profil,
 * toast, dan memindahkan fokus ke judul sesudah dialog ditutup.
 * Kalau diubah:
 *   - Menghapus kunci `active`: dua unggahan beruntun bisa memanggil AI dua kali.
 *   - Menghapus pemeriksaan `aiConsent`: PDF dikirim ke AI tanpa persetujuan (backend tetap menolak dengan 400).
 *   - Mengganti `selectionFromPlan` dengan semua item: duplikat ikut ditulis ulang.
 */
// Kartu ini hidup di luar stepper, jadi tampil di semua langkah. PDF dikirim ke server hanya untuk dibaca; tidak
// ada yang ditulis sebelum pengguna mencentang item di dialog pratinjau dan menekan "Tambahkan ke profil".
// Alur yang sama dipakai saat CV diunggah di kartu CV untuk Dilampirkan (startFromCv).
const LinkedInImportCard = forwardRef<LinkedInImportHandle, Props>(function LinkedInImportCard({ userId, secondary = false, existing, disabledReason, onImported }, ref) {
  // useState: `const [nilai, setNilai] = useState(awal)` (destructuring array). Tiap pemanggilan setter memicu render ulang.
  //   phase    = tahap impor (lihat tipe Phase)
  //   source   = dari mana impor dimulai ("card" atau "cv")
  //   error    = pesan galat yang ditampilkan di kartu (string kosong = tidak ada)
  //   expanded = apakah isi kartu dibuka (hanya berarti pada mode secondary)
  //   preview  = pratinjau mentah dari server (untuk menampilkan peringatan)
  //   plan     = rencana impor hasil buildImportPlan
  //   selected = himpunan kunci item yang tercentang. `Set<string>` = tipe generik: Set berisi string.
  //   aiConsent= kotak centang persetujuan AI
  // `useState<ImportPreview | null>(null)` = tipe gabungan (union): bisa ImportPreview atau null.
  const [phase, setPhase] = useState<Phase>("idle");
  const [source, setSource] = useState<ImportSource>("card");
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [aiConsent, setAiConsent] = useState(false);
  // useRef<HTMLHeadingElement>(null): referensi ke elemen <h2> (tipe generik menyebut jenis elemennya). Dihubungkan lewat
  // atribut ref={heading} pada <h2>; sesudah dipasang, `heading.current` menunjuk elemen aslinya. Dipakai untuk
  // memindahkan fokus keyboard (focusHeading).
  const heading = useRef<HTMLHeadingElement>(null);
  // `active` = kunci "ada impor berjalan". Bertahan antar render dan berubah seketika (beda dengan state).
  // true sejak impor dimulai sampai dialog ditutup: satu impor (satu panggilan AI) pada satu waktu. Ref, bukan state,
  // supaya dua pemicu dalam satu putaran render tidak lolos bersamaan.
  const active = useRef(false);
  // Pola "ref yang diperbarui di setiap render": `existingRef.current = existing;` dijalankan di setiap render, sehingga
  // .current selalu berisi props terbaru. Fungsi async yang dibuat pada render lama (mis. runImport yang menunggu server
  // sampai satu menit) membaca `existingRef.current` pada saat dipakai, bukan nilai `existing` yang "membeku" di closure
  // render lama. Hal yang sama berlaku untuk blockedRef (apakah impor sedang dinonaktifkan).
  // Isi profil terbaru saat jawaban server tiba (bukan saat berkas dipilih): duplikat dicek terhadap data yang paling baru.
  const existingRef = useRef(existing);
  existingRef.current = existing;
  const blockedRef = useRef(!!disabledReason);
  blockedRef.current = !!disabledReason;

  // Nilai turunan yang dihitung ulang tiap render (bukan state). `!!x` = ubah ke boolean (true bila x berisi teks).
  // `focusHeading` memindahkan fokus keyboard ke judul lewat setTimeout 0 (menunda sampai render dan dialog selesai;
  // alasan pastinya tidak tercatat di kode, kemungkinan agar fokus tidak direbut komponen lain yang sedang ditutup).
  const reading = phase === "reading";
  const blocked = !!disabledReason;
  const focusHeading = () => window.setTimeout(() => heading.current?.focus(), 0);

  // close: menutup dialog. Melepas kunci `active`, kembali ke tahap idle, dan mengembalikan fokus ke judul. Dipanggil dari
  // tombol Batal/Lewati, dari penutupan dialog, dan sesudah penyimpanan.
  // Pratinjau dibiarkan sampai impor berikutnya supaya isi dialog tidak mendadak kosong saat animasi tutup.
  const close = () => {
    active.current = false;
    setPhase("idle");
    focusHeading();
  };

  // fail: menampilkan pesan galat di dua tempat sekaligus: teks merah di kartu (state `error`) dan toast.
  const fail = (message: string) => {
    setError(message);
    toast.error(message);
  };

  /**
   * Satu putaran impor: periksa berkas -> kirim ke server -> susun rencana -> buka pratinjau.
   * Parameter: file = PDF pilihan pengguna; from = "card" atau "cv"; consented = apakah persetujuan AI sudah diberikan.
   * Nilai kembali: Promise<void>. Hasilnya lewat state (phase, preview, plan, selected, error), bukan lewat return.
   * Langkah:
   *   1. Tanpa persetujuan: tampilkan pesan lalu berhenti (tidak ada permintaan jaringan).
   *   2. Pasang kunci `active`, kosongkan hasil impor sebelumnya.
   *   3. validateLinkedInPdfFile: nama/jenis PDF, tidak kosong, maksimal 5 MB.
   *   4. phase "reading" (dan toast loading untuk sumber "cv").
   *   5. Baca 5 byte pertama berkas dan pastikan diawali "%PDF" (ditolak di browser tanpa menunggu server).
   *   6. automationApi.importLinkedInPdf dengan argumen file dan consented -> ImportPreview.
   *   7. buildImportPlan(preview, existingRef.current) -> plan; setSelected(defaultSelection(plan)); phase "review".
   * Kasus galat: semua kegagalan lewat giveUp (lepas kunci, kembali idle, tampilkan pesan; untuk "cv" diberi awalan "CV
   * tersimpan, tetapi ..."). Bagian finally selalu menutup toast loading.
   * Efek samping: permintaan jaringan ke backend (yang memanggil layanan AI). TIDAK menulis ke database.
   * Kalau diubah: memakai `existing` dari closure alih-alih existingRef.current membuat duplikat dicek terhadap profil lama,
   * karena handle startFromCv dibuat sekali dan menyimpan runImport dari render pertama.
   */
  const runImport = async (file: File, from: ImportSource, consented: boolean) => {
    // Penjaga persetujuan. Toast hanya untuk sumber "cv": pengguna sedang melihat kartu CV, bukan kartu ini, sehingga teks
    // merah di kartu ini mudah terlewat (alasan pastinya tidak tercatat di kode; ini dugaan).
    if (!consented) {
      const message = "Centang persetujuan pemrosesan CV oleh layanan AI sebelum memulai impor.";
      setError(message);
      if (from === "cv") toast.info(message);
      return;
    }
    active.current = true;
    setError("");
    setPreview(null);
    setPlan(null);
    setSelected(new Set());
    setSource(from);
    // problem(message): untuk sumber "cv" pesan diberi awalan "CV tersimpan, tetapi isinya belum bisa dibaca ..."; untuk
    // sumber "card" dipakai apa adanya. giveUp: jalan keluar standar saat gagal.
    const problem = (message: string) => (from === "cv" ? describeCvImportFailure(message) : message);
    const giveUp = (message: string) => {
      active.current = false;
      setPhase("idle");
      fail(problem(message));
    };

    const check = validateLinkedInPdfFile(file);
    // `return giveUp(...)`: giveUp mengembalikan void; `return` di sini hanya untuk menghentikan runImport.
    if (!check.ok) return giveUp(check.reason);

    setPhase("reading");
    // Toast loading hanya untuk sumber "cv" (kartu ini sendiri sudah menampilkan "Membaca PDF..." saat sumbernya "card").
    // `toast.loading` mengembalikan id; undefined bila tidak dipakai.
    const notice = from === "cv" ? toast.loading(CV_IMPORT_READING) : undefined;
    try {
      // file.slice(0, 5) = Blob.slice: mengambil 5 byte pertama tanpa memuat seluruh berkas ke memori; `.text()` mengubahnya jadi
      // string (Promise, jadi `await`).
      // Penanda %PDF diperiksa di browser supaya berkas yang salah ditolak tanpa menunggu server.
      if (!hasPdfMagic(await file.slice(0, 5).text())) {
        return giveUp("Berkas ini bukan PDF yang sah. Pakai PDF profil LinkedIn (Lainnya, Simpan ke PDF) atau PDF CV biasa.");
      }
      // Memanggil backend. `result` bertipe ImportPreview (sudah dibersihkan parseImportPreview di dalam importLinkedInPdf).
      // Dari titik ini sampai tombol Tambahkan ke profil tidak ada yang ditulis ke database.
      const result = await automationApi.importLinkedInPdf(file, consented);
      const nextPlan = buildImportPlan(result, existingRef.current);
      setPreview(result);
      setPlan(nextPlan);
      // Bawaan: semua item yang boleh dicentang (status new atau update) sudah tercentang.
      setSelected(defaultSelection(nextPlan));
      setPhase("review");
    } catch (err) {
      giveUp(describeLinkedInImportError(err));
    } finally {
      if (notice !== undefined) toast.dismiss(notice);
    }
  };

  // onPick: penanganan pemilihan berkas di kartu (event onChange pada <input type="file">).
  // Langkah: ambil berkas pertama (`files?.[0]` = optional chaining dan indeks, hasilnya undefined bila tidak ada),
  // kosongkan nilai input (supaya memilih berkas yang SAMA lagi tetap memicu onChange), hentikan bila tidak ada berkas
  // atau impor lain sedang berjalan, simpan nilai centang AI lalu kosongkan (persetujuan berlaku untuk satu impor), lalu
  // jalankan runImport. Tipe `React.ChangeEvent<HTMLInputElement>` = tipe event perubahan pada elemen <input>.
  const onPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || active.current) return;
    const consented = aiConsent;
    setAiConsent(false);
    await runImport(file, "card", consented);
  };

  // useImperativeHandle(ref, () => objek, deps): mengisi `ref` milik induk dengan objek { startFromCv }. Array dependensi
  // [] berarti objek dibuat SEKALI (render pertama) dan tidak diperbarui. Karena itu runImport yang tertangkap adalah
  // versi render pertama; itu aman karena runImport hanya memakai ref dan setter state yang stabil (lihat catatan di bawah).
  // startFromCv(file, consented): pintu masuk dari kartu CV. Urutan penjagaan, masing-masing menampilkan toast info lalu keluar:
  //   1. bukan PDF (cvImportEligibility); 2. impor dinonaktifkan (blockedRef.current, mis. profil belum termuat penuh);
  //   3. persetujuan AI belum diberikan; 4. impor lain sedang berjalan (active.current).
  // Bila semua lolos: runImport(file, "cv", consented). Dipanggil oleh ResumeCard di src/routes/profile.tsx.
  // Sintaks `async startFromCv(...) { ... }` di dalam objek = method async singkat.
  useImperativeHandle(
    ref,
    () => ({
      async startFromCv(file: File, consented: boolean) {
        if (!cvImportEligibility(file).eligible) {
          toast.info(CV_IMPORT_SKIPPED_NOT_PDF);
          return;
        }
        if (blockedRef.current) {
          toast.info(CV_IMPORT_SKIPPED_BLOCKED);
          return;
        }
        if (!consented) {
          toast.info("CV tersimpan, tetapi belum dikirim ke layanan AI karena persetujuan belum diberikan.");
          return;
        }
        if (active.current) {
          toast.info(CV_IMPORT_SKIPPED_BUSY);
          return;
        }
        await runImport(file, "cv", consented);
      },
    }),
    // Array dependensi kosong (`[]`) di bawah ini: efeknya objek handle dibuat sekali. Komentar di bawah menjelaskan alasannya
    // (runImport hanya memakai ref dan setter state yang stabil).
    // runImport hanya memakai ref dan setter state yang stabil
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  /**
   * Menulis pilihan pengguna ke profil. Dipanggil tombol "Tambahkan ke profil".
   * Langkah:
   *   1. Ambil item new/update yang tercentang (selectionFromPlan); bila kosong berhenti.
   *   2. phase "saving" (dialog tidak bisa ditutup, tombol nonaktif).
   *   3. Fungsi penulis dari linkedinImportService dipanggil dengan userId dan selection -> CommitResult. Bila melempar galat: toast galat, kembali ke "review".
   *   4. summarizeCommit(result): "failed" -> toast galat, dialog TETAP terbuka (tidak ada yang tersimpan).
   *      "partial" -> toast peringatan; "success" -> toast sukses.
   *   5. Bila ada yang tertulis (addedTotal > 0) panggil callback induk dengan result agar halaman Profil menyegarkan datanya; galat di
   *      sini hanya memunculkan toast peringatan karena data sudah tersimpan.
   *   6. close().
   * Efek samping: menulis ke Supabase (profiles dan tabel profil lain), toast, memanggil callback induk.
   * Kalau diubah: bila `return` pada kasus "failed" dihapus, dialog tertutup walau tidak ada yang tersimpan dan pilihan
   * pengguna hilang.
   */
  const onConfirm = async () => {
    if (!plan) return;
    const selection = selectionFromPlan(plan, selected);
    if (selectionSize(selection) === 0) return;
    setPhase("saving");
    // Deklarasi dipisah dari penugasan karena nilainya diisi di dalam blok try, tetapi dipakai sesudah blok itu. TypeScript
    // memastikan `result` sudah terisi karena cabang catch selalu `return`.
    let result: CommitResult;
    try {
      result = await commitLinkedInImport(userId, selection);
    } catch (err) {
      toast.error(describeError(err, "Data belum tersimpan. Coba lagi."));
      setPhase("review");
      return;
    }
    const summary = summarizeCommit(result);
    if (summary.kind === "failed") {
      // Tidak ada yang tersimpan: dialog tetap terbuka supaya pilihan tidak hilang dan bisa dicoba lagi.
      toast.error(summary.message);
      setPhase("review");
      return;
    }
    if (summary.kind === "partial") toast.warning(summary.message);
    else toast.success(summary.message);
    if (addedTotal(result) > 0) {
      try {
        await onImported(result);
      } catch {
        toast.warning("Data sudah tersimpan, tetapi tampilan belum diperbarui. Muat ulang halaman untuk melihatnya.");
      }
    }
    close();
  };

  // `saving` = apakah sedang menulis ke profil. Dipakai untuk menonaktifkan tombol dan menahan penutupan dialog.
  const saving = phase === "saving";
  // showBody: isi kartu terlihat bila bukan mode secondary, ATAU sudah dibuka pengguna (`expanded`), ATAU sedang membaca,
  // ATAU ada galat, ATAU tahap bukan idle. Jadi saat mode secondary dan terlipat, kartu terbuka sendiri begitu ada yang
  // perlu dilihat pengguna.
  // STATUS REQ-049: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/profileImportCollapse.test.ts, e2e profile-cv-import.spec) | E2E BELUM
  // Sebagai opsi kedua (di bawah kartu CV) isinya dilipat; terbuka sendiri saat PDF dibaca, ada galat, atau dialog tampil.
  const showBody = !secondary || expanded || reading || !!error || phase !== "idle";
  // total = jumlah baris yang akan ditulis bila pengguna menekan Tambahkan ke profil (`plan ? ... : 0` = ternary).
  // `spinner` = elemen JSX yang disimpan di variabel supaya bisa dipakai di beberapa tempat.
  const total = plan ? selectionSize(selectionFromPlan(plan, selected)) : 0;
  const spinner = <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />;

  // Struktur JSX (dari atas ke bawah). JSX = HTML di dalam JavaScript; `{ekspresi}` menyisipkan nilai JavaScript;
  // `kondisi && <elemen/>` = tampil bila kondisi true (padanan @if); `a ? b : c` = ternary (@if/@else); `.map` = perulangan
  // (@foreach) dan elemen hasil perulangan butuh atribut `key` yang unik.
  //   <section aria-labelledby> kartu pembungkus (kelasnya berbeda untuk mode secondary)
  //     <div> baris utama:
  //       sisi kiri: <h2 ref={heading}> berisi judul; pada mode secondary judul menjadi <button> pelipat (aria-expanded,
  //                  ikon ChevronDown berputar); bila showBody, di bawahnya teks bantuan, kotak centang persetujuan AI
  //                  (Checkbox + <label>), catatan CV, dan tautan ke kartu CV (hanya bila bukan secondary)
  //       sisi kanan (bila showBody): <input type="file" className="peer sr-only"> disembunyikan secara visual (sr-only
  //                  = hanya terbaca pembaca layar) dan <label htmlFor> bergaya tombol; kelas peer-focus-visible membuat
  //                  label bercincin fokus saat input tersembunyi difokus keyboard. Nonaktif bila membaca, diblokir,
  //                  tahap bukan idle, atau persetujuan belum dicentang.
  //     pesan: sedang membaca (role="status"), alasan dinonaktifkan, galat (role="alert")
  //     <Dialog open={phase === "review" || phase === "saving"}> pratinjau:
  //        onOpenChange: menutup lewat close() hanya bila tidak sedang menyimpan.
  //        onInteractOutside/onEscapeKeyDown: dicegah (preventDefault) saat saving, jadi klik di luar atau tombol Esc tidak
  //                  menutup dialog di tengah penulisan.
  //        header (judul dan keterangan bergantung `source`), daerah gulir berisi peringatan server + satu
  //        <ReviewSection> per seksi, pesan "Tidak ada data baru" bila tak ada yang bisa dicentang, dan footer berisi
  //        jumlah terpilih serta tombol Batal/Lewati dan Tambahkan ke profil.
  // Komentar JSX di dalam markup tidak ditambahkan agar kode tidak berubah.
  return (
    <section aria-labelledby="li-import-heading" className={secondary ? "mb-6 rounded-2xl border-2 border-dashed border-black/[12%] bg-black/[2%] p-4" : "glass mb-6 rounded-2xl p-5 md:p-6"}>
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <h2 id="li-import-heading" ref={heading} tabIndex={-1} className={`${secondary ? "text-sm " : ""}font-semibold flex items-center gap-2 focus:outline-none`}>
            {secondary ? (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={showBody}
                aria-controls={showBody ? "li-import-body" : undefined}
                className="-mx-1 inline-flex min-h-11 items-center gap-2 rounded-lg px-1 text-left hover:text-[#0A5BE0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A5BE0]/50"
              >
                <FileUp className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" /> Opsi lain: Impor dari PDF LinkedIn
                <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${showBody ? "rotate-180" : ""}`} aria-hidden="true" />
              </button>
            ) : (
              <><FileUp className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" /> Impor dari PDF LinkedIn</>
            )}
          </h2>
          {showBody && (
          <div id="li-import-body">
          <p id="li-import-hint" className="mt-1 text-sm text-muted-foreground">{LINKEDIN_PDF_HINT}</p>
          <p className="mt-1 text-xs text-muted-foreground">{LINKEDIN_PDF_PRIVACY}</p>
          <div className="mt-3 flex items-start gap-2 text-sm">
            <Checkbox
              id="li-import-ai-consent"
              checked={aiConsent}
              onCheckedChange={(checked) => setAiConsent(checked === true)}
              disabled={reading || blocked}
              aria-describedby="li-import-ai-consent-copy"
            />
            <label id="li-import-ai-consent-copy" htmlFor="li-import-ai-consent" className="cursor-pointer leading-relaxed">
              {AI_CV_CONSENT_TEXT}
            </label>
          </div>
          <p id="li-import-cv-note" className="mt-1 text-xs text-muted-foreground" data-testid="li-import-cv-note">{LINKEDIN_PDF_CV_NOTE}</p>
          {!secondary && (
            <p className="mt-1 text-xs">
              <a href="#resume-section" className="font-semibold text-[#0A5BE0] underline underline-offset-2">Punya CV biasa? Unggah di kartu CV untuk Dilampirkan</a>
            </p>
          )}
          </div>
          )}
        </div>

        {showBody && (
        <div className="shrink-0" aria-busy={reading}>
          <input
            id="li-import-file"
            type="file"
            accept="application/pdf,.pdf"
            onChange={onPick}
            disabled={reading || blocked || phase !== "idle" || !aiConsent}
            aria-describedby={error ? "li-import-hint li-import-error" : "li-import-hint"}
            className="peer sr-only"
          />
          <label
            htmlFor="li-import-file"
            className={`${btnBase} w-full md:w-auto border-[#0A5BE0]/30 bg-[#0A5BE0]/5 text-[#0A5BE0] hover:bg-[#0A5BE0]/10 peer-focus-visible:ring-2 peer-focus-visible:ring-[#0A5BE0] ${
              reading || blocked || phase !== "idle" || !aiConsent ? "opacity-60 pointer-events-none" : "cursor-pointer"
            }`}
          >
            {reading ? spinner : <FileUp className="h-4 w-4" aria-hidden="true" />}
            {reading ? "Membaca PDF..." : "Pilih PDF LinkedIn"}
          </label>
        </div>
        )}
      </div>

      {reading && (
        <p className="mt-3 text-xs text-muted-foreground" role="status">
          PDF sedang dibaca. Ini bisa sampai satu menit; jangan tutup halaman ini.
        </p>
      )}
      {blocked && (
        <p className="mt-3 flex items-start gap-2 text-xs text-amber-800" role="status">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {disabledReason}
        </p>
      )}
      {error && (
        <p id="li-import-error" className="mt-3 flex items-start gap-2 text-xs text-red-600" role="alert">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {error}
        </p>
      )}

      <Dialog open={phase === "review" || phase === "saving"} onOpenChange={(open) => { if (!open && !saving) close(); }}>
        <DialogContent
          className="max-w-2xl max-h-[90vh] flex flex-col gap-4 rounded-2xl border-2 border-[#16150F]/15 bg-white p-0"
          onInteractOutside={(e) => { if (saving) e.preventDefault(); }}
          onEscapeKeyDown={(e) => { if (saving) e.preventDefault(); }}
        >
          <DialogHeader className="px-6 pt-6 pr-12">
            <DialogTitle className="font-display text-xl text-[#16150F]">{source === "cv" ? CV_IMPORT_DIALOG_TITLE : "Periksa data dari PDF"}</DialogTitle>
            <DialogDescription className="text-sm text-[#16150F]/70">
              {source === "cv" ? CV_IMPORT_DIALOG_HINT : "Centang yang mau ditambahkan. Belum ada yang tersimpan sampai kamu menekan Tambahkan ke profil."}
            </DialogDescription>
          </DialogHeader>

          {/* Div biasa, bukan ScrollArea Radix: lihat catatan di ApprovalReviewModal soal tinggi viewport. */}
          <div className="flex-1 min-h-0 overflow-y-auto px-6" data-testid="linkedin-import-scroll">
            {preview && preview.warnings.length > 0 && (
              <ul className="mb-4 space-y-1 rounded-xl border-2 border-amber-200 bg-amber-50 p-3 text-xs text-amber-900" role="status">
                {preview.warnings.map((w) => (
                  <li key={w} className="flex items-start gap-2">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {w}
                  </li>
                ))}
              </ul>
            )}
            {plan &&
              SECTIONS.map(({ key, title }) => (
                <ReviewSection
                  key={key}
                  title={title}
                  items={plan[key] as Array<ImportItem<unknown>>}
                  selected={selected}
                  disabled={saving}
                  note={
                    key === "skills"
                      ? "Tingkat skill diisi otomatis karena PDF LinkedIn tidak memuatnya. Ubah nanti di langkah Pendidikan dan skills."
                      : undefined
                  }
                  onToggle={(itemKey) => setSelected((prev) => toggleItem(plan, itemKey, prev))}
                  onAll={(on) => setSelected((prev) => setSectionSelection(plan, key, prev, on))}
                />
              ))}
            {plan && countSelected(plan, defaultSelection(plan)) === 0 && (
              <p className="py-6 text-center text-sm text-muted-foreground">Tidak ada data baru di PDF ini. Semuanya sudah ada di profilmu atau tidak bisa ditambahkan.</p>
            )}
          </div>

          <div className="flex flex-col gap-3 border-t border-black/[6%] px-6 pb-6 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground" role="status">{total} item dipilih</p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <button type="button" onClick={close} disabled={saving} className={`${btnBase} border-black/[8%] bg-black/[4%] hover:bg-black/[7%]`}>
                {source === "cv" ? "Lewati" : "Batal"}
              </button>
              <button
                type="button"
                onClick={onConfirm}
                disabled={saving || total === 0}
                className="min-h-11 px-5 rounded-xl bg-[#0A5BE0] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#0A5BE0]/90 transition disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {saving && spinner}
                {saving ? "Menambahkan..." : "Tambahkan ke profil"}
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
});

// Ekspor bawaan: dipakai sebagai `import LinkedInImportCard, { type LinkedInImportHandle } from ...` di halaman Profil.
// Komponen ReviewSection di bawah dideklarasikan sesudah dipakai; itu sah karena deklarasi `function` di-hoist
// (dikenali sejak awal modul).
export default LinkedInImportCard;

/**
 * Satu seksi daftar item yang bisa dicentang di dialog pratinjau (mis. "Pengalaman kerja (3)").
 * Parameter: title = judul seksi; items = item rencana seksi itu; selected = himpunan kunci tercentang; disabled = true
 * saat menyimpan; note = catatan opsional di atas daftar; onToggle(key) = centang/lepas satu item; onAll(on) =
 * centang/kosongkan semua. Parameternya objek yang di-destructure dengan tipe ditulis inline.
 * Nilai kembali: null bila tidak ada item, selain itu <section>. Efek samping: tidak ada (state ada di induk).
 * Tampilan tiap item: kotak centang (nonaktif untuk status duplicate/invalid), judul, lencana status
 * ("Lengkapi yang kosong" untuk update, "Sudah ada" untuk duplicate, "Tidak bisa ditambahkan" + alasan untuk invalid),
 * detail, dan catatan (hanya untuk item yang bisa dicentang). Tombol "Pilih semua"/"Kosongkan" hanya muncul bila ada
 * lebih dari satu item yang bisa dicentang.
 * Kalau diubah: bila `isSelectable` dilonggarkan, item duplicate bisa dicentang dan akan ditulis ulang ke profil.
 */
function ReviewSection({
  title,
  items,
  selected,
  disabled,
  note,
  onToggle,
  onAll,
}: {
  title: string;
  items: Array<ImportItem<unknown>>;
  selected: ReadonlySet<string>;
  disabled: boolean;
  note?: string;
  onToggle: (key: string) => void;
  onAll: (on: boolean) => void;
}) {
  // Seksi kosong tidak digambar sama sekali.
  if (items.length === 0) return null;
  // selectable = item yang boleh dicentang (status new/update). allOn = true bila semuanya sudah tercentang
  // (`every` = benar untuk semua elemen; `&&` memastikan array tidak kosong), dipakai untuk menentukan teks tombol
  // "Kosongkan" atau "Pilih semua".
  const selectable = items.filter(isSelectable);
  const allOn = selectable.length > 0 && selectable.every((i) => selected.has(i.key));
  // id judul untuk aria-labelledby, dibuat dari judul seksi: regex /\s+/g = satu atau lebih spasi (\s+), flag g = semua
  // kemunculan, diganti "-"; lalu huruf kecil. Contoh "Profil dasar" menjadi "li-import-sec-profil-dasar".
  const headingId = `li-import-sec-${title.replace(/\s+/g, "-").toLowerCase()}`;
  // Struktur JSX: <section> > baris judul (<h3> dengan jumlah item + tombol Pilih semua/Kosongkan) > catatan > <ul> berisi
  // <li> per item. Tiap <li> membungkus <label> sehingga mengeklik di mana pun di baris ikut mencentang kotaknya.
  // `item.status === "invalid" && <span>...` dan sejenisnya = lencana yang hanya tampil untuk status tertentu.
  return (
    <section aria-labelledby={headingId} className="mb-5">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 id={headingId} className="text-sm font-semibold">
          {title} <span className="font-normal text-muted-foreground">({items.length})</span>
        </h3>
        {selectable.length > 1 && (
          <button
            type="button"
            onClick={() => onAll(!allOn)}
            disabled={disabled}
            className="min-h-11 rounded-lg px-3 text-xs font-medium text-[#0A5BE0] hover:bg-[#0A5BE0]/10 disabled:opacity-60"
          >
            {allOn ? "Kosongkan" : "Pilih semua"}
          </button>
        )}
      </div>
      {note && selectable.length > 0 && <p className="mb-2 text-xs text-muted-foreground">{note}</p>}
      <ul className="space-y-2">
        {items.map((item) => {
          const selectableItem = isSelectable(item);
          return (
            <li key={item.key}>
              <label
                className={`flex min-h-11 items-start gap-3 rounded-xl border-2 p-3 transition ${
                  selectableItem ? "cursor-pointer border-black/[8%] bg-black/[4%] hover:bg-black/[7%]" : "border-black/[6%] bg-black/[2%] opacity-80"
                }`}
              >
                <Checkbox
                  checked={selectableItem && selected.has(item.key)}
                  disabled={!selectableItem || disabled}
                  onCheckedChange={() => onToggle(item.key)}
                  className="mt-0.5"
                />
                <span className="min-w-0 flex-1 text-sm">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-medium break-words">{item.title}</span>
                    {item.status === "update" && <span className="rounded-full bg-[#0A5BE0]/10 px-2 py-0.5 text-xs font-medium text-[#0A5BE0]">Lengkapi yang kosong</span>}
                    {item.status === "duplicate" && <span className="rounded-full bg-black/[6%] px-2 py-0.5 text-xs font-medium text-muted-foreground">Sudah ada</span>}
                    {item.status === "invalid" && <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">Tidak bisa ditambahkan</span>}
                  </span>
                  <span className="block break-words text-xs text-muted-foreground">{item.detail}</span>
                  {item.status === "invalid" && <span className="block text-xs text-red-700">{item.reason}</span>}
                  {selectableItem && item.notes.map((n) => (
                    <span key={n} className="block text-xs text-amber-800">{n}</span>
                  ))}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

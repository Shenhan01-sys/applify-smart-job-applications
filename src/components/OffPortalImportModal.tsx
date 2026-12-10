/**
 * OffPortalImportModal.tsx: jendela (modal) "Impor Lowongan dari Poster, Caption, atau Link" di halaman /jobs.
 *
 * PERAN FILE
 * "Off-portal" berarti lowongan yang tidak berasal dari portal kerja yang dipindai Applify (JobStreet, Dealls, dan
 * sebagainya), melainkan dari poster, caption media sosial, atau tautan yang ditempel pengguna. Modal ini mengurus
 * alurnya di sisi layar, dalam lima langkah:
 *  1. Pengguna mengisi tautan, caption, dan/atau mengunggah gambar poster (PNG, JPG, WebP, maksimal 5 MB).
 *  2. Tombol "Analisis & Pratinjau" mengirim isian itu ke backend untuk diurai menjadi kandidat lowongan. Langkah ini
 *     TIDAK menyimpan apa pun ke database.
 *  3. Pengguna mencentang kandidat yang benar, sambil melihat kanal lamaran dan indikasi penipuan tiap kandidat.
 *  4. Tombol "Simpan N Lowongan Pribadi" menyimpan kandidat terpilih sebagai lowongan pribadi milik pengguna.
 *  5. Tombol "Buat Draf & Persetujuan" menutup modal dan menyerahkan lowongan itu ke halaman induk untuk membuka
 *     AIApplyModal. Modal ini sendiri tidak membuat draf dan tidak mengirim lamaran.
 *
 * POSISI DI ALUR APPLIFY
 *  - Dipanggil oleh src/routes/jobs.tsx: `<OffPortalImportModal open onOpenChange onSaved onApplySavedJob />`. Tombol
 *    pembukanya di jobs.tsx mengubah state showOffPortalModal. onSaved memuat ulang daftar lowongan (kecuali mode
 *    demo), dan onApplySavedJob adalah handleApply milik jobs.tsx yang membuka AIApplyModal.
 *  - Memanggil src/services/automationApi.ts, yang meneruskan ke backend Fastify: POST /api/jobs/off-portal/parse
 *    (stateless, tanpa menulis DB) dan POST /api/jobs/off-portal/save (menulis lowongan privat ke tabel `jobs`, lihat
 *    backend/services/off-portal-save.service.ts).
 *  - Memakai src/lib/offPortal.ts (validasi poster, label kanal, tipe respons), src/lib/apiErrors.ts (pesan galat),
 *    src/lib/jobCardData.ts (tautan aman), dan src/components/ui/dialog.tsx (kerangka modal).
 *  - Tipe JobData diimpor dari src/components/JobCard.tsx.
 *
 * ANALOGI LARAVEL
 *  - Modal ini seperti form dua langkah: `parse` mirip action `preview()` yang menghitung dan menampilkan hasil tanpa
 *    menyimpan, `save` mirip `store()` yang baru menulis ke database.
 *  - State (useState) mirip properti publik komponen Livewire; input yang nilainya diikat ke state (`value=` dan
 *    `onChange=`) mirip `wire:model`.
 *  - Komponen React adalah fungsi yang mengembalikan JSX, mirip Blade component. Bedanya, komponen digambar ulang di
 *    browser setiap kali state atau props-nya berubah, tanpa memuat ulang halaman.
 *
 * DAFTAR ISI
 *  - OffPortalImportModalProps   tipe props (open, onOpenChange, onSaved, onApplySavedJob).
 *  - fileToBase64DataUrl         membaca File gambar menjadi teks data URL base64.
 *  - detectBrowserQrUrls         membaca kode QR di gambar memakai BarcodeDetector bawaan browser (bila ada).
 *  - OffPortalImportModal        komponen utama, berisi:
 *      state, resetPreview, handleFileChange, clearPoster, handleOpenChange, handleAnalyze, toggleIndex,
 *      handleSavePrivate, pillClass, dan JSX modal.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *  1. "Kenapa ada `runId`?" Untuk membuang jawaban server yang terlambat. Tiap proses async mencatat `runId.current`
 *     saat mulai; menutup modal menaikkannya. Bila jawaban datang sesudah modal ditutup, nomornya tidak sama lagi,
 *     sehingga hasilnya diabaikan dan tidak muncul di modal yang dibuka berikutnya.
 *  2. "Apakah tombol Analisis menyimpan ke database?" Tidak. Endpoint parse bersifat stateless. Penulisan baru terjadi
 *     saat tombol "Simpan N Lowongan Pribadi" ditekan.
 *  3. "Mengapa poster dicek di browser padahal server juga mengecek?" Pengecekan di browser (ukuran dan 'magic bytes'
 *     di awal berkas) hanya untuk memberi tahu pengguna lebih cepat. Server tetap membatasi ukuran isi permintaan dan
 *     memvalidasi tautan sendiri; kode di sini tidak bisa dijadikan satu-satunya pengaman.
 *  4. "Apa yang terjadi bila `handleOpenChange` diganti langsung dengan `onOpenChange`?" Isian dan hasil pratinjau lama
 *     tidak dibersihkan, dan jawaban server yang terlambat bisa muncul di modal berikutnya.
 */

// ---- IMPOR -----------------------------------------------------------------------------------------------------
// react: pustaka UI. `useState` menyimpan data yang bila berubah menggambar ulang komponen; `useRef` membuat kotak
// `{ current: ... }` yang bertahan antar render tanpa memicu gambar ulang, dan di file ini dipakai untuk menunjuk
// elemen DOM asli (input berkas, textarea) serta untuk penghitung `runId`. Keduanya adalah "hook": fungsi berawalan
// `use` yang hanya boleh dipanggil di tubuh komponen, tidak di dalam if atau loop.
import { useRef, useState } from "react";
// lucide-react: pustaka ikon. Tiap ikon adalah komponen React yang menggambar SVG, mis. `<Info className="h-4 w-4" />`
// (className berisi kelas Tailwind CSS untuk ukuran). Semua ikon yang diimpor di sini dipakai di JSX di bawah.
import {
  AlertTriangle,
  BookmarkPlus,
  CheckCircle2,
  ExternalLink,
  FileImage,
  Info,
  Link2,
  Loader2,
  Mail,
  MessageCircle,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
// Akhir impor dari "lucide-react".
} from "lucide-react";
// components/ui/dialog.tsx: pembungkus komponen modal dari shadcn/ui yang dibangun di atas Radix UI Dialog (pustaka
// modal yang menangani fokus, tombol Escape, dan atribut aksesibilitas). Dialog = pengendali buka/tutup;
// DialogContent = kotak modal beserta latar gelap dan tombol X; DialogHeader, DialogTitle, DialogDescription =
// judul dan penjelasan yang dibaca pembaca layar.
// Awalan "@/" adalah alias folder src/ (diatur di tsconfig.json dan vite.config.ts).
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
// automationApi: objek berisi fungsi pemanggil backend Fastify (mirip kelas Service yang membungkus Http::post()).
// Di file ini: parseOffPortal (pratinjau) dan saveOffPortalJobs (simpan).
import { automationApi } from "@/services/automationApi";
// describeApiError: mengubah galat dari API (kode status, kode galat dari server) menjadi kalimat bahasa Indonesia
// untuk pengguna. Parameter kedua adalah kalimat cadangan bila galatnya tidak dikenali.
import { describeApiError } from "@/lib/apiErrors";
// safeExternalHref: hanya meloloskan tautan http/https (selain itu null), supaya `javascript:` atau `data:` dari
// teks yang ditempel pengguna tidak menjadi tautan yang bisa diklik.
import { safeExternalHref } from "@/lib/jobCardData";
// lib/offPortal.ts: fungsi murni untuk alur off-portal.
//   OFF_PORTAL_SOCIAL_CAPTION_HINT(label) : kalimat ajakan menempel caption untuk tautan media sosial.
//   describeOffPortalChannel(job)         : label, warna, dan keterangan kanal lamaran satu kandidat.
//   describeUnreadFields(fields)          : kalimat tentang bidang yang tidak terbaca (posisi, perusahaan, lokasi).
//   detectSocialPostUrl(url)              : mengenali tautan postingan Instagram, X, Facebook, Threads, TikTok, LinkedIn.
//   savedRowToJobData(row)                : mengubah baris lowongan hasil simpan menjadi bentuk JobData.
//   validatePosterUpload({ size, headBytes }) : cek ukuran dan 'magic bytes' PNG/JPEG/WebP.
//   type OffPortalParseResponse, type SaveOffPortalResponse : bentuk jawaban server.
import {
  OFF_PORTAL_SOCIAL_CAPTION_HINT,
  describeOffPortalChannel,
  describeUnreadFields,
  detectSocialPostUrl,
  savedRowToJobData,
  validatePosterUpload,
  type OffPortalParseResponse,
  type SaveOffPortalResponse,
// Akhir impor dari "@/lib/offPortal".
} from "@/lib/offPortal";
// Impor tipe saja (`import type`): dihapus saat build, tidak ada di JavaScript hasil akhir. JobData = bentuk satu
// baris lowongan yang dipakai kartu dan jendela Lamar dengan AI.
import type { JobData } from "@/components/JobCard";

// Props = data yang dilempar induk (jobs.tsx) ke komponen ini, mirip atribut Blade component. `interface` hanya
// kontrak bentuk di TypeScript (dicek `tsc`, tidak ada saat program berjalan). Tipe `(open: boolean) => void`
// berarti "fungsi yang menerima satu boolean dan tidak mengembalikan apa pun".
interface OffPortalImportModalProps {
  // open: apakah modal tampil. Dikendalikan induk (state showOffPortalModal), bukan oleh modal sendiri
  // (pola "controlled component").
  open: boolean;
  // onOpenChange: dipanggil dengan true atau false setiap kali modal minta dibuka atau ditutup. Induk meneruskan setter
  // state-nya, sehingga induk tetap pemegang kendali.
  onOpenChange: (open: boolean) => void;
  /** Dipanggil setelah lowongan pribadi berhasil disimpan agar daftar halaman Lowongan ikut dimuat ulang. */
  onSaved: () => void;
  /** Buka AIApplyModal langsung untuk satu lowongan pribadi yang baru disimpan. */
  onApplySavedJob: (job: JobData) => void;
}

/**
 * fileToBase64DataUrl: membaca sebuah File gambar menjadi teks "data URL", mis. `data:image/png;base64,iVBOR...`.
 *
 * @param file  Berkas yang dipilih pengguna lewat input file.
 * @returns Promise berisi teks data URL; ditolak (reject) dengan Error bila berkas tidak terbaca.
 *
 * Langkah:
 *  1. `FileReader` adalah API browser berbasis callback. Dibungkus `new Promise((resolve, reject) => ...)` agar bisa
 *     dipakai dengan `await`.
 *  2. `onload` memanggil resolve dengan `String(reader.result ?? "")`. `??` memakai "" bila result null.
 *  3. `onerror` memanggil reject dengan pesan Indonesia.
 *  4. `readAsDataURL(file)` memulai pembacaan.
 * Efek samping: tidak ada selain membaca berkas ke memori.
 * Kalau diubah: server menerima base64 polos ataupun data URL berawalan `data:image/...;base64,` (lihat
 * decodePosterImageBase64 di backend/services/poster-ocr.service.ts), jadi awalan itu boleh dibuang tanpa merusak
 * alurnya, tetapi ukuran teks tetap sekitar 1,33 kali ukuran berkas.
 */
async function fileToBase64DataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => { // bungkus FileReader (berbasis callback) menjadi Promise agar bisa dipakai dengan await
    const reader = new FileReader(); // FileReader = API browser untuk membaca isi berkas di sisi klien
    reader.onload = () => resolve(String(reader.result ?? "")); // sukses: hasilnya string data URL base64; ?? "" mencegah null
    reader.onerror = () => reject(new Error("Berkas gambar belum bisa dibaca.")); // gagal: tolak Promise dengan pesan Indonesia yang aman
    reader.readAsDataURL(file); // mulai membaca sebagai data URL; hasil datang lewat onload di atas
  });
}

/**
 * detectBrowserQrUrls (lanjutan penjelasan): mencoba membaca kode QR pada gambar poster langsung di browser.
 *
 * @param file  Berkas gambar poster.
 * @returns Daftar tautan http/https dari QR; array kosong bila browser tidak mendukung atau terjadi galat apa pun.
 *
 * Langkah:
 *  1. `BarcodeDetector` adalah API bawaan sebagian browser (tidak semua browser memilikinya) dan belum ada di tipe
 *     bawaan TypeScript. Maka `globalThis as { BarcodeDetector?: new (...) => {...} }` adalah type assertion yang
 *     memberi tahu TypeScript bentuk konstruktornya. Bila browser tidak punya, nilainya undefined.
 *  2. Bila tidak ada Detector atau `createImageBitmap` tidak tersedia, langsung mengembalikan [].
 *  3. `createImageBitmap(file)` mendekode gambar menjadi bitmap di memori.
 *  4. Detector dibuat khusus format "qr_code", lalu `detect(bitmap)` mengembalikan daftar kode beserta `rawValue`.
 *  5. Hasil dirapikan: ambil rawValue yang berupa teks (di-trim), lalu `.filter` hanya yang berawalan http:// atau https://.
 *  6. Blok `finally` selalu menutup bitmap (`close?.()`, tanda `?.` karena metode ini belum tentu ada) supaya
 *     memori dilepas walau deteksi gagal.
 *  7. `catch` terluar menelan semua galat dan mengembalikan [] (sifatnya "best-effort", usaha terbaik).
 * Efek samping: tidak ada pemanggilan jaringan; hanya membaca gambar di memori browser.
 * Kalau diubah: tautan dari sini hanya "bantuan". Server mendekode QR sendiri dan memvalidasi semua URL (lihat
 * komentar asli di bawah). Menghapus filter http(s) berarti isi QR non-web (mis. teks Wi-Fi) ikut dikirim ke server.
 */
/** Bantu baca kode QR di browser bila BarcodeDetector tersedia (best-effort; server tetap memvalidasi semua URL). */
async function detectBrowserQrUrls(file: File): Promise<string[]> {
  try { // try terluar: semua galat pendeteksian QR ditelan karena fitur ini hanya bantuan
    // Bentuk tipe di dalam `as { ... }`: `new (opts?) => { detect: (src) => Promise<Array<{ rawValue?: string }>> }`
    // artinya "sesuatu yang bisa dipanggil dengan `new` dan menghasilkan objek yang punya metode detect". `?` = opsional.
    const Detector = (globalThis as { BarcodeDetector?: new (opts?: { formats?: string[] }) => { detect: (src: unknown) => Promise<Array<{ rawValue?: string }>> } }).BarcodeDetector;
    if (!Detector || typeof createImageBitmap !== "function") return []; // tanpa BarcodeDetector atau createImageBitmap (mis. browser tertentu): kembalikan kosong; server mendekode QR sendiri
    const bitmap = await createImageBitmap(file); // dekode gambar menjadi bitmap di memori
    // try/finally bersarang di dalam try/catch: `finally` menjamin bitmap ditutup, sedangkan `catch` di bawah menangkap
    // semua galat (termasuk dari createImageBitmap) agar fungsi ini tidak pernah melempar.
    try {
      const detector = new Detector({ formats: ["qr_code"] }); // detektor khusus format QR
      const codes = await detector.detect(bitmap); // daftar kode yang terdeteksi di gambar
      // Rantai metode: `.map` mengubah tiap kode menjadi teks (atau "" bila rawValue bukan teks), lalu `.filter` menyaring.
      return codes
        .map((c) => (typeof c.rawValue === "string" ? c.rawValue.trim() : "")) // ambil isi tiap kode hanya bila berupa teks, lalu buang spasi
        // Regex `/^https?:\/\//i`: `^` awal teks, `http`, `s?` (s opsional), `:`, lalu `\/\/` (dua garis miring yang di-escape);
        // flag `i` = abaikan huruf besar-kecil. Yang tidak berawalan http:// atau https:// (termasuk teks kosong) dibuang.
        .filter((v) => /^https?:\/\//i.test(v));
    } finally { // finally selalu jalan, sukses atau galat
      bitmap.close?.(); // lepas memori bitmap (?. karena metode close belum ada di semua browser)
    }
  } catch { // galat apa pun (termasuk dari createImageBitmap) ditelan
    return []; // kembalikan daftar kosong; alur analisis tetap jalan
  }
}

/**
 * OffPortalImportModal: komponen modal impor lowongan off-portal.
 *
 * @param open             Apakah modal tampil (dikendalikan induk).
 * @param onOpenChange     Dipanggil dengan true/false saat modal minta dibuka atau ditutup.
 * @param onSaved          Dipanggil setelah server menyatakan ada lowongan yang tersimpan, agar induk memuat ulang daftar.
 * @param onApplySavedJob  Dipanggil dengan JobData satu lowongan pribadi yang baru disimpan; induk membuka AIApplyModal.
 * @returns JSX berisi Dialog (judul, area isian, area pratinjau, tombol Tutup).
 *
 * Alur data (urut):
 *  1. Input url/caption/poster -> state (sourceUrl, rawText, posterBase64, clientQrUrls).
 *  2. handleAnalyze -> POST /api/jobs/off-portal/parse -> state `preview` (kandidat lowongan, peringatan, OCR/QR).
 *  3. Pengguna mencentang kandidat -> state `selectedIndexes` (himpunan indeks kandidat terpilih).
 *  4. handleSavePrivate -> POST /api/jobs/off-portal/save -> state `saveResult` (daftar baris tersimpan atau pemberitahuan
 *     migrasi database belum aktif).
 *  5. Tombol "Buat Draf & Persetujuan" -> handleOpenChange(false) lalu onApplySavedJob(savedRowToJobData(saved)).
 * Kasus tepi: poster tidak sah (ukuran 0, lebih dari 5 MB, bukan PNG/JPEG/WebP) ditolak di browser; tautan media sosial
 * tanpa caption memunculkan petunjuk menempel caption; pratinjau kosong menampilkan pesan, bukan tombol simpan; modal
 * ditutup saat permintaan berjalan -> jawaban diabaikan (runId).
 * Efek samping: dua panggilan jaringan ke backend (parse dan save), pemanggilan callback induk, dan mengubah nilai
 * elemen input berkas (reset) lewat ref. Penulisan database hanya terjadi di langkah simpan, dan dilakukan server.
 * Kalau diubah: (a) tombol Analisis hanya boleh aktif bila salah satu masukan terisi (lihat `disabled` dan penjaga di
 * handleAnalyze, dua tempat yang harus sama); (b) menghapus penjaga `runId` membuat jawaban lama bisa muncul di modal baru;
 * (c) menghapus `resetPreview()` pada onChange input membuat pratinjau lama tetap tampil walau isian sudah diganti.
 */
export function OffPortalImportModal({ open, onOpenChange, onSaved, onApplySavedJob }: OffPortalImportModalProps) {
  // useRef<HTMLInputElement | null>(null): kotak yang kelak menunjuk elemen <input type="file"> asli di halaman (diisi React
  // lewat atribut `ref={fileInputRef}` di JSX). Perlu untuk mengosongkan pilihan berkas lewat `fileInputRef.current.value = ""`,
  // karena input berkas tidak bisa dikendalikan lewat state. Tipe `X | null` karena sebelum tampil isinya null.
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // Sama, untuk <textarea> caption: dipakai memindahkan fokus keyboard ke sana (`captionRef.current?.focus()`).
  const captionRef = useRef<HTMLTextAreaElement | null>(null);
  // Pola "run id" (nomor putaran): lihat penjelasan di handleAnalyze dan handleSavePrivate. Dipakai sebagai ref, bukan
  // state, karena mengubahnya tidak perlu menggambar ulang modal.
  // Naik tiap modal ditutup, supaya jawaban pratinjau atau simpan yang terlambat tidak muncul di modal yang dibuka berikutnya.
  const runId = useRef(0);
  // ---- STATE -----------------------------------------------------------------------------------------------------
  // useState(nilaiAwal) mengembalikan [nilai, fungsiPengubah]. Memanggil fungsiPengubah menyimpan nilai baru lalu meminta
  // React memanggil ulang fungsi komponen ("render ulang") sehingga tampilan ikut berubah. Mengubah variabel biasa tidak
  // memicu apa pun. Padanan: properti publik Livewire.
  //   sourceUrl        : isi kolom "Tautan lowongan".
  //   rawText          : isi kolom caption.
  //   posterName       : nama berkas poster terpilih (untuk label "Siap dibaca: ...").
  //   posterBase64     : isi poster sebagai data URL base64, dikirim ke server.
  //   clientQrUrls     : tautan QR yang sudah terbaca di browser. `useState<string[]>([])` memakai generic untuk memberi tahu
  //                      TypeScript bahwa isinya array string (tanpa itu, [] disimpulkan sebagai never[] sehingga tidak
  //                      bisa diisi string).
  //   fileError        : pesan galat unggah poster.
  //   parsing          : true selama menunggu jawaban parse (tombol Analisis dinonaktifkan).
  //   parseError       : pesan galat analisis.
  //   preview          : jawaban parse (OffPortalParseResponse) atau null sebelum ada. `X | null` = "bisa kosong".
  //   selectedIndexes  : Set<number> berisi indeks kandidat yang dicentang. `Set` = himpunan nilai unik.
  //   saving           : true selama menyimpan.
  //   saveError        : pesan galat simpan.
  //   saveResult       : jawaban simpan (SaveOffPortalResponse) atau null.
  const [sourceUrl, setSourceUrl] = useState("");
  const [rawText, setRawText] = useState(""); // caption yang ditempel pengguna
  const [posterName, setPosterName] = useState(""); // nama berkas poster yang dipilih (untuk ditampilkan)
  const [posterBase64, setPosterBase64] = useState(""); // isi poster sebagai data URL base64 yang dikirim ke server; kosong bila tanpa poster
  const [clientQrUrls, setClientQrUrls] = useState<string[]>([]); // tautan dari kode QR yang dibaca browser (bantuan; server tetap memvalidasi)
  const [fileError, setFileError] = useState(""); // pesan galat pemilihan berkas
  const [parsing, setParsing] = useState(false); // true selama menunggu jawaban analisis
  const [parseError, setParseError] = useState(""); // pesan galat analisis
  const [preview, setPreview] = useState<OffPortalParseResponse | null>(null); // hasil pratinjau dari server (kandidat lowongan); null = belum dianalisis
  const [selectedIndexes, setSelectedIndexes] = useState<Set<number>>(new Set()); // himpunan indeks kandidat yang dicentang; Set dipilih agar centang ganda tidak terjadi
  const [saving, setSaving] = useState(false); // true selama menyimpan
  const [saveError, setSaveError] = useState(""); // pesan galat penyimpanan
  const [saveResult, setSaveResult] = useState<SaveOffPortalResponse | null>(null); // hasil simpan dari server (berhasil, daftar lowongan tersimpan, tanda migrasi belum jalan)

  /**
   * resetPreview: mengosongkan hasil pratinjau dan semua pesan galat atau hasil simpan, TANPA menyentuh isian pengguna.
   * Dipanggil setiap isian berubah (tautan, caption, poster) supaya pratinjau lama yang sudah tidak sesuai tidak tertinggal.
   * Efek samping: lima pemanggilan setter state, jadi komponen digambar ulang. Tidak mengambil parameter.
   * Kalau diubah: bila `setSelectedIndexes(new Set())` dihapus, centangan lama bisa terbawa ke pratinjau berikutnya.
   */
  const resetPreview = () => {
    setPreview(null); // kosongkan pratinjau
    setSelectedIndexes(new Set()); // kosongkan centang
    setSaveResult(null); // kosongkan hasil simpan
    setSaveError(""); // kosongkan galat simpan
    setParseError(""); // kosongkan galat analisis
  };

  /**
   * handleFileChange: dipasang pada onChange input berkas; memvalidasi poster yang dipilih lalu menyiapkannya untuk dikirim.
   *
   * @param e  Event perubahan input. `React.ChangeEvent<HTMLInputElement>` hanya dipakai sebagai tipe (namespace React
   *           dari @types/react), bukan nilai yang diimpor.
   * @returns Promise<void> (fungsi `async`).
   *
   * Langkah:
   *  1. Bersihkan fileError dan pratinjau lama.
   *  2. `e.target.files?.[0]` mengambil berkas pertama (daftar bisa null; `?.[0]` aman untuk itu). Bila tidak ada
   *     (pengguna membatalkan), kosongkan semua state poster lalu selesai.
   *  3. Baca 12 byte pertama: `file.slice(0, 12).arrayBuffer()`, ubah ke `Uint8Array`, lalu panggil validatePosterUpload
   *     yang memeriksa ukuran (lebih dari 0 dan paling banyak 5 MB) dan 'magic bytes' PNG/JPEG/WebP. Magic bytes = tanda
   *     pengenal di awal isi berkas, jadi berkas yang hanya diganti ekstensinya tetap ditolak.
   *  4. Bila tidak sah: tampilkan pesan, kosongkan state poster, dan kosongkan nilai input berkas agar memilih berkas
   *     yang sama lagi tetap memicu onChange.
   *  5. Bila sah: `Promise.all([...])` menjalankan pembacaan base64 dan deteksi QR bersamaan lalu menunggu keduanya;
   *     `const [dataUrl, qrUrls] = ...` adalah destructuring array.
   *  6. Simpan nama berkas, base64, dan tautan QR ke state.
   *  7. `catch`: galat tak terduga menjadi pesan "Berkas gambar belum bisa dibaca..." dan state poster dikosongkan.
   * Efek samping: mengubah beberapa state, membaca berkas ke memori, mengosongkan elemen input lewat ref.
   * Kalau diubah: melewati validatePosterUpload berarti berkas besar atau bukan gambar baru ditolak oleh server, bukan oleh
   * browser (pengguna menunggu lebih lama).
   */
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setFileError(""); // hapus galat berkas lama
    resetPreview(); // hasil analisis lama tidak berlaku lagi untuk berkas baru
    const file = e.target.files?.[0]; // berkas pertama yang dipilih; ?. karena files bisa null
    if (!file) { // pengguna membatalkan pilihan berkas
      setPosterName(""); // kosongkan nama
      setPosterBase64(""); // kosongkan isi poster
      setClientQrUrls([]); // kosongkan tautan QR
      return; // selesai tanpa membaca apa pun
    }
    try { // try/catch karena membaca berkas bisa gagal
      const headBuf = await file.slice(0, 12).arrayBuffer(); // baca 12 byte pertama saja (magic bytes) untuk mengenali jenis gambar tanpa memuat seluruh berkas
      const check = validatePosterUpload({ size: file.size, headBytes: new Uint8Array(headBuf) }); // validasi di browser: ukuran maksimal dan jenis PNG/JPEG/WebP; server tetap memvalidasi lagi
      if (!check.ok) { // berkas ditolak
        setFileError(check.error); // tampilkan alasan penolakan
        setPosterName(""); // kosongkan nama
        setPosterBase64(""); // kosongkan isi poster
        setClientQrUrls([]); // kosongkan tautan QR
        if (fileInputRef.current) fileInputRef.current.value = ""; // kosongkan elemen input berkas agar berkas yang sama bisa dipilih ulang
        return; // berhenti: tidak ada yang dikirim ke server
      }
      const [dataUrl, qrUrls] = await Promise.all([fileToBase64DataUrl(file), detectBrowserQrUrls(file)]); // dua pekerjaan berjalan bersamaan: baca isi berkas dan baca QR; keduanya tidak melempar galat QR
      setPosterName(file.name); // simpan nama berkas
      setPosterBase64(dataUrl); // simpan isi poster (data URL)
      setClientQrUrls(qrUrls); // simpan tautan QR yang ditemukan
    } catch { // galat membaca berkas
      setFileError("Berkas gambar belum bisa dibaca. Coba pilih ulang gambar poster."); // pesan galat netral
      setPosterName(""); // kosongkan nama
      setPosterBase64(""); // kosongkan isi poster
      setClientQrUrls([]); // kosongkan tautan QR
    }
  };

  /**
   * clearPoster: dipasang pada tombol "Hapus gambar". Mengosongkan semua state poster (nama, base64, tautan QR, galat),
   * mengosongkan input berkas, dan menghapus pratinjau. Isian tautan dan caption dibiarkan.
   */
  const clearPoster = () => {
    setPosterName(""); // kosongkan nama poster
    setPosterBase64(""); // kosongkan isi poster
    setClientQrUrls([]); // kosongkan tautan QR
    setFileError(""); // hapus galat berkas
    if (fileInputRef.current) fileInputRef.current.value = ""; // kosongkan elemen input berkas
    resetPreview(); // hasil analisis lama tidak berlaku lagi tanpa poster
  };

  /**
   * handleOpenChange: satu-satunya pintu buka/tutup modal. Dipasang pada `<Dialog onOpenChange=...>`, pada tombol "Tutup",
   * dan dipanggil juga sebelum membuka AIApplyModal.
   *
   * @param next  true bila modal diminta dibuka, false bila diminta ditutup.
   *
   * Langkah bila `next` false: (1) naikkan `runId.current` supaya jawaban server yang sedang berjalan menjadi basi,
   * (2) kosongkan semua isian, state poster, dan pratinjau, (3) set parsing dan saving ke false, (4) kosongkan input
   * berkas. Apa pun nilai `next`, terakhir meneruskan ke `onOpenChange(next)` milik induk, sehingga induk yang mengubah
   * state `open`.
   * Catatan: `runId.current += 1` tidak menggambar ulang (ini ref, bukan state).
   * Kalau diubah: bila penutupan tidak lewat fungsi ini (mis. induk langsung menutup lewat prop), isian lama akan muncul
   * lagi saat modal dibuka berikutnya.
   */
  // Ditutup lewat tombol X, Escape, tombol Tutup, atau klik di luar: semua jalur lewat sini, dan isian lama dibuang
  // supaya modal yang dibuka lagi tidak menampilkan hasil simpan sebelumnya.
  const handleOpenChange = (next: boolean) => {
    if (!next) { // hanya saat modal ditutup (next false): bersihkan seluruh isian
      runId.current += 1; // naikkan nomor putaran supaya jawaban server yang terlambat dibuang (lihat runId)
      setSourceUrl(""); // kosongkan tautan
      setRawText(""); // kosongkan caption
      setPosterName(""); // kosongkan nama poster
      setPosterBase64(""); // kosongkan isi poster
      setClientQrUrls([]); // kosongkan tautan QR
      setFileError(""); // kosongkan galat berkas
      setParsing(false); // hentikan tampilan memproses
      setSaving(false); // hentikan tampilan menyimpan
      resetPreview(); // kosongkan pratinjau, centang, dan hasil
      if (fileInputRef.current) fileInputRef.current.value = ""; // kosongkan elemen input berkas
    }
    onOpenChange(next); // teruskan ke induk (jobs.tsx) yang menyimpan status buka/tutup
  };

  // Bukan state: dihitung ulang tiap render dari sourceUrl. Berisi `{ label }` bila tautan adalah postingan media sosial
  // (Instagram, X, Facebook, Threads, TikTok, atau postingan LinkedIn), selain itu null. Dipakai menampilkan petunjuk
  // "tempel caption", karena isi postingan media sosial tidak bisa dibaca server (butuh login).
  const socialHint = detectSocialPostUrl(sourceUrl);

  /**
   * handleAnalyze: dipasang pada tombol "Analisis & Pratinjau". Mengirim isian ke backend untuk diurai menjadi kandidat
   * lowongan, lalu menyimpan hasilnya sebagai pratinjau. TIDAK menulis database.
   *
   * Langkah:
   *  1. Penjaga: bila caption, tautan, dan poster kosong semua, tampilkan pesan dan berhenti.
   *  2. `const myRun = runId.current` mencatat nomor putaran saat ini.
   *  3. Set parsing true dan bersihkan pesan lama.
   *  4. `await automationApi.parseOffPortal({...})` -> POST /api/jobs/off-portal/parse. Isian kosong dikirim sebagai
   *     `undefined` (`teks.trim() || undefined`) sehingga kuncinya hilang saat diubah ke JSON. `sourceType` dipilih dengan
   *     prioritas: ada poster -> "off_portal_poster", else ada caption -> "off_portal_caption", else "off_portal_link".
   *  5. Bila `myRun !== runId.current`, modal sempat ditutup selama menunggu: jawaban dibuang.
   *  6. Simpan pratinjau, lalu centang SEMUA kandidat secara bawaan: `new Set(res.jobs.map((_, idx) => idx))` membuat
   *     himpunan indeks 0..n-1 (parameter pertama `_` berarti "tidak dipakai").
   *  7. Bila `res.needsCaption` (hanya ada tautan media sosial), pindahkan fokus ke kolom caption.
   *  8. `catch`: ubah galat menjadi pesan lewat describeApiError, kecuali jawabannya sudah basi.
   *  9. `finally`: parsing kembali false, kecuali jawabannya sudah basi (handleOpenChange sudah mengaturnya).
   * Kalau diubah: bila dua pengecekan `myRun` dihapus, jawaban yang terlambat bisa mengisi pratinjau di modal yang dibuka
   * berikutnya. Server memberi 401 bila belum login dan 429 bila terlalu sering memanggil; keduanya ditampilkan lewat
   * describeApiError.
   */
  const handleAnalyze = async () => {
    // Penjaga yang sama dipakai di atribut `disabled` tombol Analisis (di JSX); keduanya harus tetap sejalan.
    if (!rawText.trim() && !sourceUrl.trim() && !posterBase64) {
      setParseError("Tempel caption, isi tautan lowongan, atau unggah gambar poster terlebih dahulu."); // validasi dasar sebelum memanggil server: wajib ada caption, tautan, atau poster
      return; // keluar tanpa memanggil jaringan
    }
    const myRun = runId.current; // catat nomor putaran saat ini untuk mendeteksi jawaban basi
    setParsing(true); // tampilkan memproses
    setParseError(""); // hapus galat analisis lama
    setSaveError(""); // hapus galat simpan lama
    setSaveResult(null); // hapus hasil simpan lama
    try { // try/catch/finally karena memanggil backend
      // `await` menunggu Promise selesai tanpa membekukan halaman. Bila server membalas status non-2xx, apiFetch melempar
      // galat dan eksekusi loncat ke `catch`. Isi payload dijelaskan per baris di bawah.
      const res = await automationApi.parseOffPortal({
        // `x.trim() || undefined`: bila hasil trim "" (kosong, dianggap false), pakai undefined. `JSON.stringify` membuang
        // kunci yang bernilai undefined, jadi server tidak menerima kunci itu sama sekali.
        rawText: rawText.trim() || undefined,
        sourceUrl: sourceUrl.trim() || undefined, // kirim tautan hanya bila ada
        imageBase64: posterBase64 || undefined, // kirim poster hanya bila ada
        // Tautan QR hanya dikirim bila ada (array tidak kosong).
        qrUrls: clientQrUrls.length > 0 ? clientQrUrls : undefined,
        sourceType: posterBase64 ? "off_portal_poster" : rawText.trim() ? "off_portal_caption" : "off_portal_link", // jenis sumber: poster, caption, atau link menurut isian yang ada
      });
      if (myRun !== runId.current) return; // jawaban datang saat modal sudah ditutup atau dibuka ulang: buang
      setPreview(res); // simpan hasil pratinjau; endpoint ini tidak menyimpan apa pun ke database
      // `new Set(res.jobs.map((_, idx) => idx))`: `map` di sini hanya mengambil indeks; hasilnya himpunan {0, 1, ..., n-1}
      // sehingga semua kandidat tercentang. Pengguna menghilangkan centang yang tidak diinginkan.
      setSelectedIndexes(new Set(res.jobs.map((_, idx) => idx)));
      // `setTimeout(fn, 0)` menunda fn sampai kode yang sedang berjalan selesai. Alasan pastinya tidak tercatat di kode;
      // kemungkinan agar fokus dipindahkan sesudah React selesai memperbarui tampilan. `?.focus()` aman bila ref masih null.
      // Hanya link postingan sosial: arahkan pengguna langsung ke kolom caption.
      if (res.needsCaption) setTimeout(() => captionRef.current?.focus(), 0);
    } catch (err) { // galat dari server (401 belum login, 429 terlalu sering, 5xx, jaringan)
      // Cek basi yang sama: galat dari putaran lama tidak boleh memunculkan pesan di modal yang sudah ditutup atau dibuka ulang.
      if (myRun !== runId.current) return;
      setParseError(describeApiError(err, "Lowongan belum bisa dibaca saat ini. Periksa isi masukan lalu coba lagi.")); // pesan Indonesia dari describeApiError; kalimat cadangan menyebut apa yang bisa dilakukan
    } finally { // finally selalu jalan
      // `finally` selalu jalan, baik berhasil maupun galat. Jawaban basi tidak menyentuh state (state sudah direset saat ditutup).
      if (myRun === runId.current) setParsing(false);
    }
  };

  /**
   * toggleIndex: mencentang atau menghilangkan centang satu kandidat (dipasang pada onChange kotak centang).
   *
   * @param idx  Indeks kandidat di `preview.jobs`.
   *
   * Memakai bentuk fungsi `setSelectedIndexes((prev) => ...)` (updater): `prev` adalah himpunan terkini. Isinya disalin
   * dulu (`new Set(prev)`) lalu diubah, bukan mengubah himpunan lama. React membandingkan state berdasarkan referensi;
   * bila himpunan yang sama dimutasi lalu dikembalikan, React menganggap tidak ada perubahan dan tidak menggambar ulang.
   * Kalau diubah: mengubah `prev` langsung (`prev.add(idx)`) membuat centangan tidak ikut berubah di layar.
   */
  const toggleIndex = (idx: number) => {
    setSelectedIndexes((prev) => { // updater function: React memberi himpunan terkini sebagai prev
      const next = new Set(prev); // salin dulu (state tidak boleh diubah langsung agar React melihat objek baru)
      if (next.has(idx)) next.delete(idx); // bila sudah tercentang, hapus centangnya
      else next.add(idx); // bila belum, tambahkan
      return next; // kembalikan himpunan baru sebagai state berikutnya
    });
  };

  /**
   * handleSavePrivate: dipasang pada tombol "Simpan N Lowongan Pribadi". Menyimpan kandidat yang dicentang sebagai
   * lowongan pribadi milik pengguna.
   *
   * Langkah:
   *  1. Tanpa pratinjau, berhenti.
   *  2. `preview.jobs.filter((_, idx) => selectedIndexes.has(idx))` memilih kandidat yang indeksnya ada di himpunan.
   *  3. Bila tidak ada yang terpilih, tampilkan pesan dan berhenti.
   *  4. Catat `myRun`, set saving true, bersihkan pesan lama.
   *  5. `await automationApi.saveOffPortalJobs(chosen)` -> POST /api/jobs/off-portal/save. Server menulis baris ke tabel
   *     `jobs` sebagai lowongan privat milik pengguna dan melaporkan hasilnya (`saved`, `jobs`, `migrationRequired`).
   *  6. Bila `res.saved`, panggil `onSaved()` SEBELUM pengecekan basi: lowongan sudah tersimpan di server walau modal
   *     sempat ditutup, jadi daftar di induk tetap harus dimuat ulang.
   *  7. Bila putaran basi, berhenti tanpa menyentuh state; selain itu simpan jawaban ke saveResult.
   *  8. `catch` dan `finally` bekerja sama seperti di handleAnalyze.
   * Kalau diubah: memindahkan `onSaved()` ke bawah pengecekan basi berarti daftar tidak dimuat ulang bila modal ditutup
   * saat penyimpanan berjalan.
   */
  const handleSavePrivate = async () => {
    if (!preview) return; // tanpa pratinjau tidak ada yang bisa disimpan
    const chosen = preview.jobs.filter((_, idx) => selectedIndexes.has(idx)); // kandidat yang indeksnya ada di himpunan centang
    if (chosen.length === 0) { // tidak ada yang dipilih
      setSaveError("Pilih minimal satu kandidat lowongan untuk disimpan."); // pesan agar memilih minimal satu kandidat
      return; // keluar tanpa memanggil server
    }
    const myRun = runId.current; // catat nomor putaran untuk mendeteksi jawaban basi
    setSaving(true); // tampilkan menyimpan dan kunci tombol
    setSaveError(""); // hapus galat simpan lama
    setSaveResult(null); // hapus hasil simpan lama
    try { // try/catch/finally karena memanggil backend
      const res = await automationApi.saveOffPortalJobs(chosen); // POST ke backend menyimpan kandidat sebagai lowongan pribadi milik pengguna (tabel jobs); input: array kandidat terpilih, output: { saved, jobs, migrationRequired, message }
      // Lowongan sudah tersimpan di server walau modal sempat ditutup, jadi daftar tetap dimuat ulang.
      if (res.saved) onSaved();
      if (myRun !== runId.current) return; // jawaban basi: modal sudah ditutup; jangan sentuh state
      setSaveResult(res); // simpan hasil agar panel tersimpan atau pemberitahuan migrasi tampil
    } catch (err) { // galat server atau jaringan
      if (myRun !== runId.current) return; // jawaban basi: buang
      setSaveError(describeApiError(err, "Lowongan pribadi belum bisa disimpan saat ini. Coba lagi nanti.")); // pesan Indonesia dari describeApiError dengan kalimat cadangan
    } finally { // finally selalu jalan
      if (myRun === runId.current) setSaving(false); // buka kunci tombol hanya bila putaran masih berlaku
    }
  };

  // pillClass: memetakan nama kanal ke kelas warna Tailwind lencana (ats hijau, email biru, extension biru muda,
  // selain itu kuning). Isinya setara dengan `channelPillClass` di JobCard.tsx, hanya urutan cabangnya berbeda: kode
  // serupa ada di dua file.
  const pillClass = (tone: "ats" | "email" | "extension" | "manual") =>
    tone === "ats" // kanal ats: hijau
      ? "bg-emerald-50 text-emerald-800 border-emerald-200" // kelas warna hijau
      : tone === "email" // kanal email: biru
        ? "bg-blue-50 text-blue-800 border-blue-200" // kelas warna biru
        : tone === "extension" // kanal ekstensi: biru muda
          ? "bg-[#EEF4FF] text-[#0A5BE0] border-[#0A5BE0]/20" // kelas warna biru muda
          : "bg-amber-50 text-amber-900 border-amber-200"; // selain itu (manual): kuning

  // ---- JSX (TAMPILAN) -------------------------------------------------------------------------------------------
  // Cara membaca JSX (padanan Blade): `{ekspresi}` seperti `{{ $x }}`; `{kondisi && (<X/>)}` seperti `@if`;
  // `{a ? <A/> : <B/>}` seperti `@if ... @else`; `{daftar.map((item) => <li key={...}/>)}` seperti `@foreach`, dan `key`
  // wajib unik per elemen. `className` = atribut class (kelas Tailwind CSS). `htmlFor` = atribut `for` pada label.
  // `data-testid` menandai elemen untuk tes otomatis; `role` dan `aria-*` untuk pembaca layar.
  // Input "controlled": `value={state}` + `onChange` yang memanggil setter, jadi isi input selalu sama dengan state
  // (mirip `wire:model`).
  // Struktur modal:
  //  1. `<Dialog open onOpenChange={handleOpenChange}>` -> `<DialogContent>` (kotak maksimal 90% tinggi layar, kolom flex).
  //  2. Header: ikon, judul "Impor Lowongan dari Poster, Caption, atau Link", dan keterangan.
  //  3. Area gulir berisi dua bagian:
  //     a. Isian: kolom tautan (dengan petunjuk media sosial bila socialHint), kolom caption (ref captionRef), unggah
  //        poster (ref fileInputRef, accept PNG/JPEG/WebP) dengan tombol "Hapus gambar", info "Siap dibaca", dan galat
  //        berkas; lalu tombol "Analisis & Pratinjau" (mati saat parsing atau semua masukan kosong) dan pesan parseError.
  //     b. Pratinjau, hanya bila `preview` ada: jumlah kandidat, lencana OCR dan jumlah URL QR, peringatan, jumlah
  //        tautan ditolak, lalu salah satu dari tiga keadaan: (i) tidak ada kandidat dan needsCaption -> ajakan menempel
  //        caption; (ii) tidak ada kandidat -> pesan kosong; (iii) daftar kandidat bercentang. Sesudahnya: tombol simpan
  //        (hanya bila ada kandidat dan belum tersimpan), saveError, pemberitahuan migrasi database belum aktif, dan panel
  //        "tersimpan" berisi tombol "Buat Draf & Persetujuan" per lowongan.
  //  4. Footer: tombol "Tutup" (data-testid "offportal-close") yang memanggil handleOpenChange(false).
  // Penghubung handler: kolom tautan dan caption memanggil setter state lalu resetPreview(); input poster -> handleFileChange;
  // "Hapus gambar" -> clearPoster; "Analisis & Pratinjau" -> handleAnalyze; kotak centang -> toggleIndex(idx); tombol simpan
  // -> handleSavePrivate; "Buat Draf & Persetujuan" -> handleOpenChange(false) lalu onApplySavedJob(savedRowToJobData(saved)).
  // Tanda `&amp;` di teks JSX adalah karakter "&" (entitas HTML).
  return (
    // Komponen Dialog.
    <Dialog open={open} onOpenChange={handleOpenChange}>
      {/* Kotak modal: lebar maksimal 2xl, tinggi maksimal 90 persen layar, kolom flex dengan isi yang bisa digulir. */}
      <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col overflow-hidden p-0">
        {/* Kepala modal: judul dan keterangan untuk pembaca layar. */}
        <DialogHeader className="px-6 pt-6 pb-3 border-b border-[#E0E0E0] shrink-0">
          {/* Judul modal dengan ikon. */}
          <DialogTitle className="flex items-center gap-2 text-lg font-bold">
            {/* Ikon penanda dekoratif. */}
            <BookmarkPlus className="h-5 w-5 text-[#0A5BE0]" aria-hidden="true" />
            {/* Teks judul. */}
            Impor Lowongan dari Poster, Caption, atau Link
          </DialogTitle>
          {/* Keterangan modal. */}
          <DialogDescription className="text-sm text-muted-foreground">
            {/* Teks keterangan: apa yang bisa ditempel atau diunggah. */}
            Tempel caption media sosial, tautan lowongan, atau unggah poster/tangkapan layar (termasuk kode QR). Applify memeriksa kanal lamaran dan indikasi risiko sebelum kamu menyimpannya sebagai lowongan pribadi.
          </DialogDescription>
        </DialogHeader>

        {/* Area isi yang bisa digulir (overflow-y-auto), berisi isian lalu pratinjau. */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-5">
          {/* Masukan tautan, caption, dan unggah poster */}
          <div className="space-y-4">
            {/* Kolom tautan lowongan. */}
            <div>
              {/* Label terhubung ke input lewat htmlFor. */}
              <label htmlFor="offportal-url" className="block text-sm font-medium mb-1.5">
                {/* Teks label. */}
                Tautan lowongan (opsional)
              </label>
              {/* Pembungkus untuk ikon di dalam input. */}
              <div className="relative">
                {/* Ikon tautan di kiri input. */}
                <Link2 className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                {/* Input tautan terkontrol (value dari sourceUrl, onChange menulis balik lalu mengosongkan pratinjau). */}
                <input
                  // ID elemen (dipakai label atau aria).
                  id="offportal-url"
                  // Jenis input: url.
                  type="url"
                  // Nilai terkendali dari state: sourceUrl.
                  value={sourceUrl}
                  onChange={(e) => {
                    setSourceUrl(e.target.value); // simpan ketikan ke state
                    resetPreview(); // hasil analisis lama tidak berlaku lagi
                  }}
                  // Teks petunjuk saat kosong.
                  placeholder="https://forms.gle/... atau tautan situs karier / WhatsApp"
                  // Kelas tampilan (Tailwind CSS).
                  className="w-full rounded-xl border-2 border-[#999999] pl-10 pr-4 h-11 text-base md:text-sm focus:outline-none focus:border-[#0A5BE0] bg-white"
                />
              </div>
              {/* Petunjuk khusus bila tautan berasal dari postingan media sosial: pengguna diminta menempel caption. */}
              {socialHint && (
                // Paragraf.
                <p
                  // Atribut aksesibilitas untuk pembaca layar.
                  role="status"
                  // Penanda untuk tes otomatis.
                  data-testid="offportal-social-hint"
                  // Kelas tampilan (Tailwind CSS).
                  className="mt-2 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900"
                >
                  {/* Ikon info. */}
                  <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  {/* Kalimat ajakan menempel caption sesuai media sosialnya. */}
                  <span>{OFF_PORTAL_SOCIAL_CAPTION_HINT(socialHint.label)}</span>
                </p>
              )}
            </div>

            {/* Kolom caption. */}
            <div>
              {/* Label caption. */}
              <label htmlFor="offportal-caption" className="block text-sm font-medium mb-1.5">
                {/* Teks label. */}
                Teks caption atau deskripsi lowongan (opsional)
              </label>
              {/* Textarea caption terkontrol (value dari rawText); captionRef dipakai untuk memindahkan fokus. */}
              <textarea
                // ID elemen (dipakai label atau aria).
                id="offportal-caption"
                ref={captionRef}
                // Batas atribut input.
                rows={4}
                // Nilai terkendali dari state: rawText.
                value={rawText}
                onChange={(e) => {
                  setRawText(e.target.value); // simpan ketikan caption ke state
                  resetPreview(); // hasil analisis lama tidak berlaku lagi
                }}
                // Teks petunjuk saat kosong.
                placeholder="Tempel caption Instagram, X, LinkedIn, grup WhatsApp, atau teks lowongan (boleh beberapa posisi sekaligus)..."
                // Kelas tampilan (Tailwind CSS).
                className="w-full rounded-xl border-2 border-[#999999] p-3 text-base md:text-sm focus:outline-none focus:border-[#0A5BE0] bg-white"
              />
            </div>

            {/* Kolom unggah poster. */}
            <div>
              {/* Label unggah poster. */}
              <label htmlFor="offportal-image" className="block text-sm font-medium mb-1.5">
                {/* Teks label termasuk batas jenis dan ukuran. */}
                Unggah gambar poster atau tangkapan layar (PNG, JPG, WebP, maks 5 MB)
              </label>
              {/* Baris input berkas dan tombol Hapus gambar. */}
              <div className="flex flex-wrap items-center gap-3">
                {/* Input berkas (hanya PNG, JPEG, WebP); fileInputRef dipakai untuk mengosongkannya lewat kode. */}
                <input
                  ref={fileInputRef}
                  // ID elemen (dipakai label atau aria).
                  id="offportal-image"
                  // Jenis input: file.
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  // Saat isian berubah: handleFileChange.
                  onChange={handleFileChange}
                  // Kelas tampilan (Tailwind CSS).
                  className="block text-sm text-muted-foreground file:mr-3 file:min-h-11 file:rounded-xl file:border-2 file:border-[#0A5BE0] file:bg-[#0A5BE0]/5 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-[#0A5BE0] hover:file:bg-[#0A5BE0]/10"
                />
                {/* Tombol Hapus gambar hanya bila ada poster terpilih. */}
                {posterName && (
                  // Tombol.
                  <button
                    // Jenis button (bukan submit form).
                    type="button"
                    // Saat diklik: clearPoster.
                    onClick={clearPoster}
                    // Kelas tampilan (Tailwind CSS).
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#CCCCCC] px-3 text-xs font-medium text-muted-foreground hover:text-red-700 hover:border-red-300"
                  >
                    {/* Ikon sampah. */}
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    {/* Teks tombol. */}
                    Hapus gambar
                  </button>
                )}
              </div>
              {/* Keterangan Siap dibaca hanya bila ada poster. */}
              {posterName && (
                // Paragraf (kelas Tailwind).
                <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-[#0A5BE0]">
                  {/* Ikon gambar. */}
                  <FileImage className="h-3.5 w-3.5" aria-hidden="true" />
                  {/* Teks nama berkas. */}
                  Siap dibaca: {posterName}
                  {/* Jumlah tautan QR yang terbaca browser, bila ada. */}
                  {clientQrUrls.length > 0 && ` (${clientQrUrls.length} tautan QR terdeteksi di browser)`}
                </p>
              )}
              {/* Pesan galat berkas hanya bila fileError terisi. */}
              {fileError && (
                // Paragraf (pesan galat atau peringatan (role alert); kelas Tailwind).
                <p role="alert" className="mt-1.5 text-xs text-red-700">
                  {/* Isi pesan galat berkas. */}
                  {fileError}
                </p>
              )}
            </div>

            {/* Baris tombol Analisis dan keterangannya. */}
            <div className="flex flex-wrap items-center gap-3">
              {/* Tombol Analisis dan Pratinjau: memanggil handleAnalyze; nonaktif saat memproses atau semua isian kosong. */}
              <button
                // Jenis button (bukan submit form).
                type="button"
                // Saat diklik: handleAnalyze.
                onClick={handleAnalyze}
                // Mati bila: parsing || (!rawText.trim() && !sourceUrl.trim() && !po....
                disabled={parsing || (!rawText.trim() && !sourceUrl.trim() && !posterBase64)}
                // Kelas tampilan (Tailwind CSS).
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0A5BE0] px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90 transition disabled:opacity-50"
              >
                {/* Spinner saat memproses, ikon bintang saat diam. */}
                {parsing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
                {/* Label berubah saat memproses. */}
                {parsing ? "Membaca teks dan kode QR..." : "Analisis & Pratinjau"}
              </button>
              {/* Keterangan: hanya membuat pratinjau, belum menyimpan ke database. */}
              <span className="text-xs text-muted-foreground">
                {/* Teks keterangan. */}
                Hanya membuat pratinjau dulu, belum menyimpan ke database.
              </span>
            </div>

            {/* Pesan galat analisis hanya bila parseError terisi. */}
            {parseError && (
              // Wadah (pesan galat atau peringatan (role alert); kelas Tailwind).
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                {/* Isi pesan galat analisis. */}
                {parseError}
              </div>
            )}
          </div>

          {/* Hasil pratinjau */}
          {preview && (
            // Wadah (penanda tes offportal-preview; kelas Tailwind).
            <div className="space-y-4 border-t border-[#E0E0E0] pt-4" data-testid="offportal-preview">
              {/* Baris judul pratinjau dan lencana ringkasan. */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                {/* Judul pratinjau dengan jumlah kandidat. */}
                <h3 className="text-sm font-bold">
                  {/* Teks judul. */}
                  Pratinjau Kandidat Lowongan ({preview.jobs.length})
                </h3>
                {/* Lencana OCR dan QR. */}
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {/* Lencana OCR hanya bila OCR dijalankan server. */}
                  {preview.ocr?.ran && (
                    // Teks sebaris (kelas Tailwind).
                    <span className="rounded-full bg-[#F5F5F5] px-2.5 py-1">
                      {/* Teks OCR: jumlah karakter terbaca atau status. */}
                      OCR: {preview.ocr.status === "ok" ? `${preview.ocr.textLength} karakter` : preview.ocr.status}
                    </span>
                  )}
                  {/* Lencana QR hanya bila server membaca URL dari kode QR. */}
                  {Array.isArray(preview.qr?.decodedUrls) && preview.qr.decodedUrls.length > 0 && (
                    // Teks sebaris (kelas Tailwind).
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 px-2.5 py-1 font-medium">
                      {/* Ikon QR. */}
                      <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                      {/* Jumlah URL QR terbaca. */}
                      {preview.qr.decodedUrls.length} URL QR terbaca
                    </span>
                  )}
                </div>
              </div>

              {/* Peringatan dari server hanya bila ada. */}
              {preview.warnings && preview.warnings.length > 0 && (
                // Wadah (pesan status (role status); kelas Tailwind).
                <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
                  {/* Satu baris per peringatan. */}
                  {preview.warnings.map((w, i) => (
                    // Paragraf (key unik untuk React; kelas Tailwind).
                    <p key={i} className="flex items-start gap-2">
                      {/* Ikon info. */}
                      <Info className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                      {/* Teks peringatan. */}
                      <span>{w}</span>
                    </p>
                  ))}
                </div>
              )}

              {/* Jumlah tautan yang ditolak server hanya bila ada. */}
              {Array.isArray(preview.rejectedUrls) && preview.rejectedUrls.length > 0 && (
                // Paragraf (kelas Tailwind).
                <p className="rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
                  {/* Kalimat: tautan tidak aman atau bukan alamat publik ditolak otomatis. */}
                  {preview.rejectedUrls.length} tautan tidak aman atau bukan alamat publik ditolak otomatis.
                </p>
              )}

              {preview.jobs.length === 0 && preview.needsCaption ? (
                // Wadah.
                <div
                  // Atribut aksesibilitas untuk pembaca layar.
                  role="status"
                  // Penanda untuk tes otomatis.
                  data-testid="offportal-needs-caption"
                  // Kelas tampilan (Tailwind CSS).
                  className="rounded-xl border-2 border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 space-y-1.5"
                >
                  {/* Judul ajakan menempel caption. */}
                  <p className="font-semibold flex items-center gap-2">
                    {/* Ikon info. */}
                    <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {/* Teks judul ajakan. */}
                    Tempel caption postingannya
                  </p>
                  {/* Penjelasan: isi postingan tidak bisa dibaca dari tautan, jadi caption perlu ditempel. */}
                  <p className="text-xs leading-relaxed">
                    {/* Teks penjelasan. */}
                    Applify belum membuat kandidat lowongan karena isi postingan tidak bisa dibaca dari tautan. Tempel caption di kolom caption di atas, lalu tekan Analisis &amp; Pratinjau lagi.
                  </p>
                </div>
              ) : preview.jobs.length === 0 ? (
                // Paragraf (kelas Tailwind).
                <p className="rounded-xl border border-[#E0E0E0] bg-[#FAFAFA] p-4 text-sm text-muted-foreground">
                  {/* Pesan tidak ada kandidat yang bisa diekstrak. */}
                  Belum ada kandidat lowongan yang bisa diekstrak. Tempel teks caption atau tautan lowongan secara manual lalu coba lagi.
                </p>
              // Cabang kalau kondisi di atas salah.
              ) : (
                // Daftar (kelas Tailwind).
                <ul className="space-y-3">
                  {/* Satu kartu per kandidat lowongan (map = perulangan). */}
                  {preview.jobs.map((job, idx) => {
                    // Isi fungsi panah di `.map` ini adalah JavaScript biasa, jadi nilai turunan per kandidat dihitung dulu sebelum `return`.
                    // ch: { label, tone, detail } kanal lamaran kandidat (mis. LinkedIn -> manual) dari lib/offPortal.ts.
                    const ch = describeOffPortalChannel(job);
                    // safeUrl: `a ? b : c` (ternary). Tautan postingan media sosial bukan tautan lamaran sehingga disembunyikan (null).
                    // Selain itu hanya http/https yang lolos safeExternalHref.
                    // Tautan postingan sosial bukan tautan lamaran (jaga-jaga bila server lama masih mengirimnya).
                    const safeUrl = detectSocialPostUrl(job.applyUrl) ? null : safeExternalHref(job.applyUrl);
                    // unreadNote: kalimat tentang bidang (posisi, perusahaan, lokasi) yang tidak terbaca dan memakai nilai bawaan; string
                    // kosong bila semuanya terbaca. String kosong bernilai false, sehingga `unreadNote && (...)` di JSX tidak menggambar apa pun.
                    const unreadNote = describeUnreadFields(job.unreadFields);
                    // `job.warnings ?? []`: bila peringatan tidak dikirim (undefined), pakai array kosong agar `.length` dan `.map` aman.
                    const jobWarnings = job.warnings ?? [];
                    // safeWa: tautan WhatsApp yang sudah disaring (hanya http/https), atau null.
                    const safeWa = safeExternalHref(job.whatsappUrl);
                    // Laporan anti-scam dari server (`job.safety.flags`) dipisah menurut tingkat: high (merah) dan caution (kuning).
                    // Flag bertingkat "info" tidak ditampilkan di sini.
                    const highFlags = job.safety.flags.filter((f) => f.severity === "high");
                    const cautionFlags = job.safety.flags.filter((f) => f.severity === "caution"); // penanda kehati-hatian dari pemeriksaan keamanan (severity caution)
                    // checked: apakah indeks kandidat ini ada di himpunan selectedIndexes (kotak centang tercentang).
                    const checked = selectedIndexes.has(idx);

                    // Struktur JSX satu kandidat (`<li key={`${fingerprint}-${idx}`}>`): baris atas berisi kotak centang, judul sebagai
                    // label yang bisa diklik (htmlFor/id berpasangan), "perusahaan · lokasi", lencana kanal (pillClass(ch.tone), tooltip
                    // ch.detail) dan lencana risiko tiga keadaan (high merah dengan jumlah flag, caution kuning, atau "Tidak ada indikasi
                    // scam" hijau). Baris tautan: "Buka tautan lamaran" (bila safeUrl), email (bila applyEmail), "Buka WhatsApp" (bila
                    // safeWa). Lalu catatan bidang tidak terbaca, daftar peringatan, dan rincian flag (`[...highFlags, ...cautionFlags]`:
                    // operator spread menggabungkan dua array, high lebih dulu).
                    return (
                      // Butir daftar (key unik untuk React; kelas Tailwind).
                      <li key={`${job.publicationFingerprint}-${idx}`} className="rounded-xl border-2 border-[#E0E0E0] p-4 space-y-2.5 bg-white">
                        {/* Baris atas kartu: kotak centang dan isi. */}
                        <div className="flex items-start gap-3">
                          {/* Kotak centang kandidat; checked dari selectedIndexes, onChange memanggil toggleIndex. */}
                          <input
                            // ID elemen (dipakai label atau aria).
                            id={`offportal-pick-${idx}`}
                            // Jenis input: checkbox.
                            type="checkbox"
                            // Status centang: checked.
                            checked={checked}
                            // Saat isian berubah: () => toggleIndex(idx).
                            onChange={() => toggleIndex(idx)}
                            // Kelas tampilan (Tailwind CSS).
                            className="mt-1 h-4 w-4 accent-[#0A5BE0]"
                          />
                          {/* Kolom isi kartu. */}
                          <div className="min-w-0 flex-1 space-y-1">
                            {/* Label judul yang juga menjadi label kotak centang (klik judul ikut mencentang). */}
                            <label htmlFor={`offportal-pick-${idx}`} className="block font-bold text-sm cursor-pointer">
                              {/* Judul lowongan. */}
                              {job.title}
                            </label>
                            {/* Baris perusahaan dan lokasi. */}
                            <p className="text-xs text-muted-foreground">
                              {/* Teks perusahaan dan lokasi. */}
                              {job.company} · {job.location}
                            </p>
                            {/* Baris lencana kanal dan risiko. */}
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              {/* Lencana kanal lamaran (ATS, email, ekstensi, atau manual) dengan warna dari pillClass. */}
                              <span className={`text-xs font-medium border px-2.5 py-0.5 rounded-full ${pillClass(ch.tone)}`} title={ch.detail}>
                                {/* Label kanal. */}
                                {ch.label}
                              </span>
                              {/* Tiga keadaan risiko penipuan: tinggi, perlu cek, atau tidak ada indikasi. */}
                              {job.safety.riskLevel === "high" ? (
                                // Teks sebaris (kelas Tailwind).
                                <span className="inline-flex items-center gap-1 text-xs font-medium border border-red-200 bg-red-50 text-red-800 px-2.5 py-0.5 rounded-full">
                                  {/* Ikon risiko tinggi. */}
                                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                                  {/* Teks risiko tinggi dengan jumlah penanda. */}
                                  Risiko tinggi ({highFlags.length})
                                </span>
                              ) : job.safety.riskLevel === "caution" ? (
                                // Teks sebaris (kelas Tailwind).
                                <span className="inline-flex items-center gap-1 text-xs font-medium border border-amber-200 bg-amber-50 text-amber-900 px-2.5 py-0.5 rounded-full">
                                  {/* Ikon perlu cek. */}
                                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                                  {/* Teks perlu cek dengan jumlah penanda. */}
                                  Perlu cek ({cautionFlags.length})
                                </span>
                              // Cabang kalau kondisi di atas salah.
                              ) : (
                                // Teks sebaris (kelas Tailwind).
                                <span className="inline-flex items-center gap-1 text-xs font-medium border border-emerald-200 bg-emerald-50 text-emerald-800 px-2.5 py-0.5 rounded-full">
                                  {/* Ikon aman. */}
                                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                  {/* Teks tidak ada indikasi penipuan; ini hasil pemeriksaan otomatis, bukan jaminan. */}
                                  Tidak ada indikasi scam
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Tautan / Email / WhatsApp terdeteksi */}
                        <div className="flex flex-wrap items-center gap-3 pl-7 text-xs">
                          {/* Tautan lamaran hanya bila lolos safeExternalHref (http atau https). */}
                          {safeUrl && (
                            // Tautan.
                            <a
                              // Tujuan tautan: safeUrl.
                              href={safeUrl}
                              // Buka di tab baru.
                              // Keamanan tautan keluar (tanpa akses ke jendela asal).
                              target="_blank"
                              rel="noopener noreferrer"
                              // Kelas tampilan (Tailwind CSS).
                              className="inline-flex min-h-11 items-center gap-1 text-[#0A5BE0] font-medium underline underline-offset-2"
                            >
                              {/* Ikon tautan luar. */}
                              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                              {/* Teks tautan. */}
                              Buka tautan lamaran
                            </a>
                          )}
                          {/* Email lamaran bila ada. */}
                          {job.applyEmail && (
                            // Teks sebaris (kelas Tailwind).
                            <span className="inline-flex items-center gap-1 text-blue-800 font-medium">
                              {/* Ikon amplop. */}
                              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                              {/* Alamat email lamaran. */}
                              {job.applyEmail}
                            </span>
                          )}
                          {/* Tautan WhatsApp hanya bila aman. */}
                          {safeWa && (
                            // Tautan.
                            <a
                              // Tujuan tautan: safeWa.
                              href={safeWa}
                              // Buka di tab baru.
                              target="_blank"
                              // Keamanan tautan keluar (tanpa akses ke jendela asal).
                              rel="noopener noreferrer"
                              // Kelas tampilan (Tailwind CSS).
                              className="inline-flex min-h-11 items-center gap-1 text-emerald-800 font-medium underline underline-offset-2"
                            >
                              {/* Ikon pesan. */}
                              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              {/* Teks tautan WhatsApp. */}
                              Buka WhatsApp
                            </a>
                          )}
                        </div>

                        {/* Catatan bidang yang tidak terbaca hanya bila ada. */}
                        {unreadNote && (
                          // Paragraf (penanda tes offportal-unread-note; kelas Tailwind).
                          <p data-testid="offportal-unread-note" className="pl-7 text-xs text-amber-900">
                            {/* Isi catatan. */}
                            {unreadNote}
                          </p>
                        )}
                        {/* Peringatan per kandidat hanya bila ada. */}
                        {jobWarnings.length > 0 && (
                          // Daftar (penanda tes offportal-job-warnings; kelas Tailwind).
                          <ul className="pl-7 space-y-1 text-xs text-amber-900" data-testid="offportal-job-warnings">
                            {/* Satu baris per peringatan. */}
                            {jobWarnings.map((w, wi) => (
                              // Butir daftar (key unik untuk React; kelas Tailwind).
                              <li key={wi} className="flex items-start gap-1.5">
                                {/* Ikon peringatan. */}
                                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                {/* Teks peringatan. */}
                                <span>{w}</span>
                              </li>
                            ))}
                          </ul>
                        )}

                        {/* Rincian laporan anti-scam */}
                        {(highFlags.length > 0 || cautionFlags.length > 0) && (
                          // Daftar (kelas Tailwind).
                          <ul className="pl-7 space-y-1 text-xs">
                            {/* Satu baris per penanda risiko (tinggi dahulu, lalu perlu cek). */}
                            {[...highFlags, ...cautionFlags].map((flag, fi) => (
                              // Butir daftar.
                              <li
                                // key unik penanda elemen daftar untuk React.
                                key={fi}
                                // Kelas tampilan (Tailwind CSS).
                                className={flag.severity === "high" ? "text-red-800" : "text-amber-900"}
                              >
                                {/* Label dan rincian penanda risiko. */}
                                <strong>{flag.label}:</strong> {flag.detail}
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}

              {/* Tombol simpan privat */}
              {preview.jobs.length > 0 && !saveResult?.saved && (
                // Wadah (kelas Tailwind).
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {/* Tombol Simpan N Lowongan Pribadi: memanggil handleSavePrivate; nonaktif saat menyimpan atau tanpa centang. */}
                  <button
                    // Jenis button (bukan submit form).
                    type="button"
                    // Saat diklik: handleSavePrivate.
                    onClick={handleSavePrivate}
                    // Mati bila: saving || selectedIndexes.size === 0.
                    disabled={saving || selectedIndexes.size === 0}
                    // Kelas tampilan (Tailwind CSS).
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#16150F] px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90 transition disabled:opacity-50"
                  >
                    {/* Spinner saat menyimpan, ikon penanda saat diam. */}
                    {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <BookmarkPlus className="h-4 w-4" aria-hidden="true" />}
                    {/* Label dengan jumlah kandidat tercentang. */}
                    {saving ? "Menyimpan..." : `Simpan ${selectedIndexes.size} Lowongan Pribadi`}
                  </button>
                </div>
              )}

              {/* Pesan galat simpan hanya bila saveError terisi. */}
              {saveError && (
                // Wadah (pesan galat atau peringatan (role alert); kelas Tailwind).
                <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                  {/* Isi pesan galat simpan. */}
                  {saveError}
                </div>
              )}

              {/* Migrasi belum ada: tampilkan pesan tenang & jelas tanpa error */}
              {saveResult && saveResult.migrationRequired && (
                // Wadah (pesan status (role status); penanda tes offportal-migration-notice; kelas Tailwind).
                <div role="status" data-testid="offportal-migration-notice" className="rounded-xl border-2 border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 space-y-1.5">
                  {/* Judul pemberitahuan bahwa penyimpanan lowongan pribadi belum aktif di database. */}
                  <p className="font-semibold flex items-center gap-2">
                    {/* Ikon info. */}
                    <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {/* Teks judul. */}
                    Penyimpanan Lowongan Pribadi Belum Aktif di Database
                  </p>
                  {/* Pesan dari server. */}
                  <p className="text-xs leading-relaxed">{saveResult.message}</p>
                </div>
              )}

              {/* Tersimpan sukses: langsung tawarkan buat draf & persetujuan */}
              {saveResult && saveResult.saved && (
                // Wadah (pesan status (role status); penanda tes offportal-saved-panel; kelas Tailwind).
                <div role="status" data-testid="offportal-saved-panel" className="rounded-xl border-2 border-emerald-300 bg-emerald-50 p-4 space-y-3">
                  {/* Judul panel berhasil disimpan. */}
                  <p className="text-sm font-semibold text-emerald-900 flex items-center gap-2">
                    {/* Ikon centang. */}
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {/* Pesan hasil simpan dari server. */}
                    {saveResult.message}
                  </p>
                  {/* Daftar lowongan yang tersimpan. */}
                  <ul className="space-y-2">
                    {/* Satu baris per lowongan tersimpan. */}
                    {saveResult.jobs.map((saved) => (
                      // Butir daftar (key unik untuk React; kelas Tailwind).
                      <li key={saved.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white border border-emerald-200 px-3 py-2">
                        {/* Kolom judul lowongan. */}
                        <div className="min-w-0">
                          {/* Judul. */}
                          <p className="text-sm font-semibold truncate">{saved.title}</p>
                          {/* Perusahaan dan lokasi. */}
                          <p className="text-xs text-muted-foreground truncate">
                            {/* Teks perusahaan dan lokasi. */}
                            {saved.company} · {saved.location}
                            {/* Penanda bila lowongan sudah pernah tersimpan. */}
                            {saved.alreadySaved ? " (sudah tersimpan)" : ""}
                          </p>
                        </div>
                        {/* Tombol Buat Draf dan Persetujuan: menutup modal lalu membuka jendela Lamar dengan AI untuk lowongan ini; modal tidak membuat draf sendiri. */}
                        <button
                          // Jenis button (bukan submit form).
                          type="button"
                          onClick={() => {
                            handleOpenChange(false); // tutup modal dan bersihkan isian
                            onApplySavedJob(savedRowToJobData(saved)); // serahkan lowongan tersimpan ke halaman induk yang membuka AIApplyModal
                          }}
                          // Kelas tampilan (Tailwind CSS).
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#0A5BE0] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 transition"
                        >
                          {/* Ikon bintang. */}
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          {/* Teks tombol (entitas amp menjadi tanda dan). */}
                          Buat Draf &amp; Persetujuan
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Kaki modal: tombol Tutup. */}
        <div className="shrink-0 flex justify-end border-t border-[#E0E0E0] px-6 py-3">
          {/* Tombol Tutup: memanggil handleOpenChange(false) sehingga isian dibersihkan. */}
          <button
            // Jenis button (bukan submit form).
            type="button"
            // Penanda untuk tes otomatis.
            data-testid="offportal-close"
            // Saat diklik: () => handleOpenChange(false).
            onClick={() => handleOpenChange(false)}
            // Kelas tampilan (Tailwind CSS).
            className="inline-flex min-h-11 items-center rounded-xl border-2 border-[#16150F] bg-white px-5 text-sm font-semibold text-[#16150F] transition hover:bg-[#16150F]/5"
          >
            {/* Teks tombol. */}
            Tutup
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

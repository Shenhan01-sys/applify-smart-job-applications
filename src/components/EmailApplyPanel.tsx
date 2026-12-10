/**
 * ============================================================================================
 * EmailApplyPanel.tsx : panel "Opsi lain: Kirim lewat Email" pada kartu persetujuan
 * ============================================================================================
 *
 * PERAN FILE
 * Komponen React ini menggambar satu panel kecil (bisa dibuka dan ditutup) di bawah kartu lamaran
 * yang sudah DISETUJUI di halaman /approvals. Lewat panel ini pengguna bisa mengirim surat lamaran
 * yang sudah ia setujui ke ALAMAT EMAIL REKRUTER (bukan ke formulir portal). Panel menampilkan
 * isi surat persis seperti yang akan dikirim, daftar lampiran (CV, surat PDF, transkrip, portofolio),
 * kolom alamat email tujuan, status koneksi Gmail, lalu meminta konfirmasi sekali lagi sebelum
 * memasukkan tugas `email_apply` ke antrean. Panel TIDAK mengirim email sendiri: pengiriman nyata
 * dilakukan worker lewat Gmail milik pengguna setelah backend memeriksa ulang persetujuannya.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipakai oleh: src/routes/approvals.tsx (satu panel per kartu yang statusnya "approved",
 *     data props-nya dari emailData hasil loadEmailApplyData di src/services/emailApplyService.ts).
 *   - Aturan boleh/tidaknya tombol aktif TIDAK ada di file ini, tetapi di fungsi murni
 *     getEmailApplyState() pada src/lib/emailApply.ts (kedaluwarsa, sudah dipakai, Gmail belum
 *     terhubung, email tidak valid, sudah ada di antrean, dst.). Komponen ini hanya membaca hasilnya.
 *   - Saat dikonfirmasi: enqueueEmailApply() (src/services/emailApplyService.ts) membangun body
 *     permintaan lalu automationApi.addToQueue() (src/services/automationApi.ts) mengirim
 *     POST /api/automation/queue ke backend Fastify. Backend memeriksa bahwa persetujuan milik
 *     pengguna, berstatus approved, dan belum kedaluwarsa; worker (worker/src/handlers/emailApply.ts)
 *     lalu mengirim surat apa adanya lewat Gmail. Lampiran dihitung di src/lib/emailAttachments.ts.
 *   - Tombol "Hubungkan Gmail" memanggil automationApi.startGmailOAuth() (POST /api/oauth/google/init)
 *     lalu mengalihkan browser ke halaman izin Google.
 *
 * ANALOGI LARAVEL
 *   - Komponen React ~ Blade component (<x-email-apply-panel :approval="$approval" .../>).
 *     Props ~ atribut yang dilempar dari Blade induk (approvals.blade.php ~ routes/approvals.tsx).
 *   - useState ~ variabel lokal yang kalau berubah membuat tampilan digambar ulang otomatis di browser
 *     (bayangkan Blade + Livewire: $open, $email, $sending ikut memicu render ulang).
 *   - enqueue() ~ Controller::store() yang memanggil Job::dispatch(): pengguna hanya menaruh tugas ke
 *     tabel antrean (automation_queue ~ tabel jobs Laravel), worker yang mengerjakannya belakangan.
 *   - getEmailApplyState() ~ Policy/Gate: satu tempat yang menjawab "boleh atau tidak, dan kalau tidak, alasannya apa".
 *
 * DAFTAR ISI
 *   - Props                : bentuk data yang diterima panel dari induk.
 *   - EmailApplyPanel      : komponen utama (default export).
 *     - changeConfirmation : buka/tutup kotak konfirmasi dan reset centang "tanpa CV".
 *     - handleConnectGmail : mulai OAuth Google.
 *     - enqueue / submit / retryKeepingCv : tiga jalan memasukkan email ke antrean.
 *     - JSX (return)       : kepala panel, ringkasan terkirim, isi panel (penjelasan, surat, lampiran,
 *                            kolom email, status Gmail, pesan, kotak konfirmasi atau tombol awal).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   1. "Apakah klik tombol ini langsung mengirim email?"
 *      Tidak. Ada dua langkah: klik "Kirim lewat Email" hanya membuka kotak konfirmasi
 *      (confirming = true). Baru klik "Ya, masukkan ke antrean" menjalankan submit() yang
 *      memasukkan tugas ke antrean. Email sungguhan baru keluar saat worker memprosesnya, dan
 *      backend memeriksa ulang persetujuan di sisi server, jadi tombol yang diakali di browser
 *      tidak cukup untuk mengirim.
 *   2. "Kenapa semua useState ada di atas, padahal ada 'return null' di tengah?"
 *      Aturan React (Rules of Hooks): hook harus dipanggil dalam urutan yang sama di setiap render.
 *      Kalau ada hook setelah `if (!state.visible) return null`, jumlah hook berubah antar render
 *      dan React melempar galat. Karena itu semua hook ditaruh sebelum return dini.
 *   3. "Di mana email tujuan divalidasi?"
 *      Bukan di komponen ini. getEmailApplyState() memanggil validateRecruiterEmail() di
 *      src/lib/emailApply.ts, dan buildEmailApplyRequest() memvalidasi lagi sebelum body dikirim.
 *      Tujuannya mencegah satu karakter seperti koma atau spasi menambah penerima ke header To.
 *   4. "Kalau CV tidak ada, apakah email tetap bisa terkirim?"
 *      Bisa, tetapi hanya bila pengguna mencentang "Saya sadar lamaran ini akan dikirim tanpa CV."
 *      Centang itu mengubah request menjadi { allowWithoutCv: true } (payload.allow_without_cv).
 *      Tanpa centang, tombol submit mati dan submit() keluar lebih awal.
 */

// React = pustaka UI. Dua hook yang dipakai di file ini:
//  - useState : "variabel ajaib" milik komponen. `const [x, setX] = useState(awal)`; memanggil setX(nilaiBaru)
//    menyimpan nilai baru DAN membuat komponen digambar ulang (render ulang = fungsi komponen dipanggil
//    lagi, hasil JSX baru dibandingkan dengan yang lama, hanya bagian yang beda yang diubah di browser).
//  - useId    : menghasilkan ID unik yang stabil per komponen. Dipakai agar `<label htmlFor>` cocok
//    dengan `<input id>` meski ada banyak panel di halaman yang sama (satu per kartu persetujuan).
import { useId, useState } from "react";
// lucide-react = pustaka ikon SVG; tiap ikon adalah komponen (<Mail className="h-4 w-4" />).
// Loader2 = ikon putar untuk keadaan "sedang memproses", AlertCircle/CheckCircle2 = peringatan/sukses,
// ShieldCheck = tanda aman, Paperclip = lampiran, ChevronUp/Down = tanda panel terbuka/tertutup.
import { Mail, ChevronDown, ChevronUp, Loader2, AlertCircle, CheckCircle2, ShieldCheck, Paperclip } from "lucide-react";
// TanStack Router = pustaka routing SPA (Single Page Application). <Link to="/profile"> ~ <a href="{{ route('profile') }}">
// di Blade, bedanya berpindah halaman tanpa memuat ulang seluruh halaman. Dipakai untuk tautan ke Profil.
import { Link } from "@tanstack/react-router";
// sonner = pustaka toast (notifikasi kecil yang muncul sebentar di pojok layar), mirip session()->flash('success', ...) di Laravel
// tetapi tampil seketika tanpa pindah halaman.
import { toast } from "sonner";
// useAuth = hook milik aplikasi (src/contexts/AuthContext.tsx) yang mengembalikan pengguna yang sedang login.
// Analogi: Auth::user() di Laravel. Alias "@/" = folder src/ (diatur di tsconfig dan konfigurasi Vite).
import { useAuth } from "@/contexts/AuthContext";
// Teks label dan petunjuk untuk "mode uji" (pengiriman nyata dimatikan di server, email tidak keluar). Lihat src/lib/emailTestMode.ts.
import { EMAIL_TEST_MODE_HINT, EMAIL_TEST_MODE_LABEL } from "@/lib/emailTestMode";
// automationApi = kumpulan fungsi pemanggil backend Fastify (src/services/automationApi.ts), mirip kelas Service
// yang memanggil route API Laravel. Di file ini hanya dipakai untuk startGmailOAuth().
import { automationApi } from "@/services/automationApi";
// describeApiError(err, fallback) = mengubah galat dari backend (kode seperti quota_exhausted, rate_limited) menjadi
// kalimat bahasa Indonesia yang aman ditampilkan ke pengguna. Teks mentah dari server tidak ditampilkan.
import { describeApiError } from "@/lib/apiErrors";
// enqueueEmailApply = membangun body permintaan email_apply lalu mengirimnya ke POST /api/automation/queue.
import { enqueueEmailApply } from "@/services/emailApplyService";
// Dari src/lib/emailApply.ts (logika murni, tanpa React):
//  - EMAIL_APPLY_EXPLANATION   : paragraf penjelasan "apa yang dikirim dan syaratnya".
//  - EMAIL_CV_RETRY_HINT/LABEL : teks tombol "Coba kirim ulang (tetap wajib CV)".
//  - canRetryWithCv            : true bila CV ada tetapi percobaan terakhir gagal mengunduhnya.
//  - describeQueueError        : galat antrean -> kalimat untuk pengguna.
//  - getEmailApplyState        : "Policy" yang menentukan panel terlihat, tombol aktif, dan pesan alasannya.
//  - isCvAttachmentFailure     : apakah percobaan terakhir gagal karena berkas CV.
//  - type ApprovalLike, EmailQueueRow : hanya tipe TypeScript (hilang saat build, tidak ada di JavaScript akhir).
// Kata kunci `type` di dalam kurung kurawal berarti "impor tipe saja".
import {
  EMAIL_APPLY_EXPLANATION, // teks penjelasan cara kerja kirim lewat email
  EMAIL_CV_RETRY_HINT, // petunjuk bila unduhan CV gagal
  EMAIL_CV_RETRY_LABEL, // label tombol coba lagi dengan CV
  canRetryWithCv, // apakah boleh mengulang dengan CV
  describeQueueError, // galat antrean menjadi pesan Indonesia
  getEmailApplyState, // menghitung keadaan panel: terlihat, aktif, diblokir, pesan, galat email
  isCvAttachmentFailure, // apakah kegagalan terakhir karena CV tidak bisa diunduh
  type ApprovalLike, // tipe bentuk minimal persetujuan
  type EmailQueueRow, // tipe baris antrean email
// Akhir impor dari "@/lib/emailApply".
} from "@/lib/emailApply";
// Dari src/lib/emailAttachments.ts: tipe rencana lampiran (AttachmentPlan), tipe lampiran yang tercatat terkirim
// (SentAttachments), dan dua fungsi yang mengubahnya menjadi kalimat ("CV (CV-Budi.pdf), Cover letter (PDF)").
import { describeNotAttached, describeSentAttachments, type AttachmentPlan, type SentAttachments } from "@/lib/emailAttachments";

/**
 * Props = "kontrak" data dari induk (routes/approvals.tsx) ke panel ini. `interface` adalah fitur TypeScript:
 * mendeskripsikan bentuk objek, dicek saat build (bukan saat berjalan). Tanda `?` berarti prop boleh tidak diberikan.
 * Analogi Laravel: daftar variabel yang dikirim controller ke view, tetapi di sini compiler memeriksanya.
 *
 *  - approval          : baris approval_requests (id, status, surat, expires_at, resume_url, job_id, ...).
 *                        Tipenya irisan (`&`): harus memenuhi ApprovalLike DAN boleh punya job_title/company.
 *  - gmailConnected    : true/false, atau null bila pengecekan status Gmail gagal (artinya "tidak diketahui").
 *  - gmailEmail        : alamat Gmail pengirim yang dikembalikan backend (dipakai untuk teks "Pengirim: ...").
 *  - used              : true bila persetujuan ini sudah dikonsumsi satu pengiriman sukses.
 *  - job               : baris antrean email_apply terbaru untuk persetujuan ini (status pending/processing/failed/...).
 *  - suggestions       : alamat email yang ditemukan di teks lowongan (hanya saran, tidak pernah diisi otomatis).
 *  - testMode, plan, sent, agentBlockedReason, onQueued : dijelaskan pada komentarnya masing-masing di bawah.
 */
interface Props {
  approval: ApprovalLike & { job_title?: string; company?: string }; // persetujuan yang akan dikirim lewat email
  gmailConnected: boolean | null; // status koneksi Gmail (true, false, atau null = tidak diketahui)
  gmailEmail: string | null; // alamat Gmail pengirim
  used: boolean; // true bila persetujuan ini sudah dikirim lewat email
  job?: EmailQueueRow | null; // tugas email di antrean (bila ada)
  suggestions?: string[]; // saran alamat email dari deskripsi lowongan
  /** Email terakhir selesai tanpa terkirim karena mode uji (log skipped): tampil "Belum dikirim (mode uji)". */
  testMode?: boolean;
  /** Lampiran yang akan dikirim (pratinjau). Tidak ada: profil atau lowongan tidak terbaca, daftar tidak ditampilkan. */
  plan?: AttachmentPlan | null;
  /** Lampiran yang tercatat pada email yang sudah terkirim. */
  sent?: SentAttachments | null;
  /** Agen sedang locked_stuck atau submit_unverified: cegah kirim ganda lewat email sebelum dicek. */
  agentBlockedReason?: "locked_stuck" | "submit_unverified" | null;
  // Fungsi callback dari induk (`=> void` = tidak mengembalikan apa-apa). Induk memakainya untuk langsung menandai
  // kartu ini "dalam antrean" tanpa menunggu data dimuat ulang dari database.
  /** Called after the backend accepted the job, so the parent can show it as queued. */
  onQueued: (approvalId: string) => void;
}

/**
 * Komponen utama panel. (Deskripsi singkat berbahasa Inggris dari penulis awal ada di blok komentar tepat di bawah ini.)
 *
 * Sintaks yang perlu diketahui:
 *   - `export default function X({ a, b = 1 }: Props)` : komponen React = fungsi biasa yang menerima satu objek
 *     props. Kurung kurawal di parameter adalah destructuring (mengambil properti objek jadi variabel),
 *     `= []` atau `= false` adalah nilai bawaan bila prop tidak dikirim induk.
 *   - Fungsi ini dipanggil ULANG setiap kali state atau props berubah (render ulang). Karena itu semua
 *     nilai turunan (state, expiresLabel, sentText, dst.) dihitung ulang tiap render, cukup murah karena hanya string.
 *
 * Langkah kerja tiap render:
 *   1. Ambil user, ID unik, dan 8 state lokal (di bawah).
 *   2. Hitung `state` lewat getEmailApplyState(); bila tidak visible (persetujuan belum approved) kembalikan null
 *      (tidak menggambar apa pun).
 *   3. Hitung turunan: ada/tidaknya CV, boleh coba ulang dengan CV, label kedaluwarsa, ringkasan lampiran terkirim.
 *   4. Gambar JSX.
 *
 * Efek samping: enqueue() memanggil API (menulis baris ke automation_queue lewat backend) dan menampilkan toast;
 * handleConnectGmail() mengalihkan browser ke Google. Selain itu komponen hanya membaca props.
 *
 * Kalau diubah: bila `if (!state.visible) return null;` dipindah ke ATAS deklarasi useState, React akan
 * mengeluh "Rendered fewer hooks than expected" saat approval berubah dari tidak-visible ke visible.
 * Bila `disabled={... || (missingCv && !confirmNoCv)}` pada tombol submit dihapus, pengguna bisa mengirim tanpa CV
 * tanpa centang konfirmasi (submit() masih menahan, tetapi tombolnya tidak lagi terlihat mati).
 */
/**
 * "Kirim lewat Email" for an approved application. Visible only for an approval with status approved
 * (see getEmailApplyState). It shows the exact letter that will be sent, asks for the recruiter address,
 * and asks once more before it enqueues an email_apply job; the backend and worker enforce the rest.
 */
// KONSEP: ini opsi lain di luar jalur utama. Untuk lowongan yang meminta lamaran dikirim ke email rekruter, pengguna mengisi alamat, mengonfirmasi, lalu enqueueEmailApply memasukkan tugas email_apply ke antrean lewat backend (POST /api/automation/queue). Worker mengirim email lewat Gmail pengguna (OAuth) dengan surat yang SUDAH disetujui dan lampiran CV. Tidak ada email terkirim sebelum persetujuan dan konfirmasi dua langkah di panel ini.
// Contoh: alamat "hrd@perusahaan.com", Gmail terhubung, CV ada. Klik "Kirim lewat Email" lalu "Ya, masukkan ke antrean": toast "Email masuk antrean" dan onQueued() memuat ulang kartu. Bila CV tidak ada: pengguna wajib mencentang "tanpa CV" dulu. Bila unduhan CV gagal: tombol coba lagi dengan CV tersedia.
// Bila gagal: ApiError (400 alamat tidak valid, 401, 409 sudah diantre, 429, dst.) ditampilkan lewat describeQueueError dan konfirmasi ditutup. Kalau diubah: bila state.enabled diabaikan, panel bisa mengantrekan email ketika Gmail belum terhubung.
export default function EmailApplyPanel({ approval, gmailConnected, gmailEmail, used, job, suggestions = [], testMode = false, plan = null, sent = null, agentBlockedReason = null, onQueued }: Props) {
  // `user` = pengguna login (atau null). Dipakai hanya untuk memutuskan menampilkan tombol "Hubungkan Gmail" (butuh user.id).
  const { user } = useAuth(); // pengguna yang login (konteks Auth)
  // Awalan ID unik untuk instance panel ini; dipakai membentuk id input, id label (htmlFor), dan id <datalist>.
  const uid = useId(); // id unik untuk label dan input
  // ---- State lokal panel. Bentuk: const [nilai, setNilai] = useState(nilaiAwal). ----
  // open          : panel terbuka (tampil isi) atau tertutup (hanya kepala). Awal: tertutup.
  const [open, setOpen] = useState(false); // true bila panel dibuka
  // email         : alamat rekruter yang sedang diketik pengguna (tidak diisi otomatis, saran hanya lewat tombol).
  const [email, setEmail] = useState(""); // alamat email tujuan yang diketik
  // confirming    : true = kotak konfirmasi "Masukkan ke antrean" sedang tampil (langkah kedua); false = tombol awal.
  const [confirming, setConfirming] = useState(false); // true bila kotak konfirmasi tampil
  // confirmNoCv   : pengguna sudah mencentang "Saya sadar lamaran ini akan dikirim tanpa CV".
  const [confirmNoCv, setConfirmNoCv] = useState(false); // true bila pengguna mencentang "kirim tanpa CV"
  // sending       : permintaan ke backend sedang berjalan (menonaktifkan tombol, menampilkan spinner).
  const [sending, setSending] = useState(false); // true saat tugas sedang diantrekan
  // retrying      : permintaan yang berjalan adalah "Coba kirim ulang (tetap wajib CV)"; hanya untuk menentukan
  //                 tombol mana yang menampilkan spinner.
  const [retrying, setRetrying] = useState(false); // true saat ulang dengan CV berjalan
  // connectingGmail : permintaan memulai OAuth Gmail sedang berjalan.
  const [connectingGmail, setConnectingGmail] = useState(false); // true saat membuka OAuth Gmail
  // error         : pesan galat terakhir untuk pengguna ("" = tidak ada galat, kotak merahnya tidak digambar).
  const [error, setError] = useState(""); // pesan galat umum panel

  /**
   * Membuka (`true`) atau menutup (`false`) kotak konfirmasi, SELALU sambil mereset centang "tanpa CV".
   *
   * Alasan: persetujuan "kirim tanpa CV" harus diberikan ulang setiap kali kotak konfirmasi dibuka, supaya
   * centang dari percobaan sebelumnya (atau dari alamat email yang sudah berganti) tidak terbawa diam-diam.
   * Dipanggil saat: tombol "Kirim lewat Email" (true), "Batal" (false), alamat email berubah (false),
   * enqueue() sukses atau gagal (false).
   *
   * Kalau diubah: bila baris setConfirmNoCv(false) dihapus, centang "tanpa CV" bisa tetap menyala pada
   * konfirmasi berikutnya sehingga email bisa terkirim tanpa CV tanpa persetujuan baru dari pengguna.
   */
  // Menutup atau membuka kotak konfirmasi sekaligus mereset centang "tanpa CV", supaya persetujuan tanpa CV tidak terbawa ke konfirmasi berikutnya.
  // Hapus konfirmasi tanpa CV.
  // Atur status konfirmasi sesuai pilihan.
  const changeConfirmation = (next: boolean) => {
    setConfirmNoCv(false);
    setConfirming(next);
  };

  /**
   * Memulai sambungan Gmail (OAuth 2.0 = alur izin standar Google): minta URL izin ke backend, lalu pindahkan
   * browser ke URL itu.
   *
   * Langkah: (1) set connectingGmail dan kosongkan error; (2) automationApi.startGmailOAuth() -> POST
   * /api/oauth/google/init mengembalikan alamat halaman izin Google; (3) window.location.assign(url) berpindah ke
   * sana (muat halaman penuh, seperti `return redirect()->away($url)` di Laravel). Sesudah pengguna menyetujui,
   * Google mengarahkan kembali ke aplikasi lewat backend (alur callback-nya ada di backend, bukan di file ini).
   *
   * Galat: ditangkap `catch`, diubah describeApiError menjadi kalimat Indonesia, dan ditampilkan di kotak merah.
   * `finally` selalu mematikan status "Membuka..." baik sukses maupun gagal.
   *
   * Kalau diubah: bila `finally` dihapus, tombol bisa tersangkut "Membuka..." setelah galat.
   */
  const handleConnectGmail = async () => {
    setConnectingGmail(true); // tandai sedang menyambung
    setError(""); // hapus galat lama
    try { // OAuth bisa gagal
      // `await` = tunggu Promise (hasil panggilan jaringan) selesai tanpa membekukan layar. Hasilnya string URL (bisa kosong).
      const url = await automationApi.startGmailOAuth();
      // Hanya berpindah bila URL tidak kosong. `assign` menaruh halaman baru di riwayat browser (tombol Back tetap berfungsi).
      if (url) window.location.assign(url);
    // `e: any` = tipe galat dilonggarkan karena JavaScript boleh melempar apa saja; describeApiError menerima `unknown`.
    } catch (e: any) {
      setError(describeApiError(e, "Koneksi Gmail belum bisa dimulai. Periksa koneksi internetmu lalu coba Hubungkan Gmail lagi. Draf dan persetujuanmu tidak hilang.")); // tampilkan pesan Indonesia; draf dan persetujuan tidak hilang
    // Selalu dijalankan.
    } finally {
      setConnectingGmail(false); // lepas penanda
    }
  };

  // ---- Keputusan boleh/tidak (bukan di komponen, tetapi di fungsi murni src/lib/emailApply.ts) ----
  // `state` berbentuk { visible, enabled, block?, message?, emailError? }:
  //   visible    : false bila persetujuan bukan "approved" -> panel tidak digambar sama sekali.
  //   enabled    : tombol "Kirim lewat Email" boleh ditekan.
  //   block      : sebab tombol mati ("expired", "used", "queued", "gmail_off", "bad_email", dst.).
  //   message    : kalimat alasan (atau catatan bila percobaan sebelumnya gagal).
  //   emailError : galat khusus untuk kolom email (hanya bila pengguna sudah mengetik sesuatu).
  // Fungsi ini dipanggil tiap render; `email` yang diketik ikut masuk (applyEmail) sehingga status tombol
  // berubah seiring pengguna mengetik.
  const state = getEmailApplyState(approval, { used, job, gmailConnected, applyEmail: email, agentBlockedReason }); // keadaan panel dihitung dari persetujuan, status antrean, Gmail, dan alamat yang diketik
  // Return dini: mengembalikan null = komponen tidak menggambar apa pun. Semua hook (useAuth, useId, useState)
  // sudah dipanggil di atas, jadi aturan hook terpenuhi. Hook baru jangan ditaruh di bawah baris ini.
  if (!state.visible) return null; // bila tidak relevan (mis. sudah selesai) panel tidak ditampilkan

  // hasApprovalCv : persetujuan memiliki tautan CV (resume_url) yang tidak kosong. `typeof ... === "string"` dulu
  // karena nilainya bisa null/undefined; baru .trim() aman dipanggil.
  // Bila pratinjau lampiran (`plan`) gagal dimuat, tetap jatuh ke `approval.resume_url` agar konfirmasi tanpa CV tidak terlewati.
  // Jika percobaan sebelumnya gagal mengunduh berkas CV (`cv_attachment_unavailable`), tampilkan juga centang kirim tanpa CV agar percobaan ulang tidak buntu.
  const hasApprovalCv = typeof approval.resume_url === "string" && approval.resume_url.trim().length > 0;
  // planNoCv : "email ini akan terkirim tanpa CV". Pakai pratinjau `plan` bila ada, kalau tidak (pratinjau gagal dimuat)
  // jatuh ke pengecekan langsung resume_url. Operator `a ? b : c` = if/else satu baris.
  const planNoCv = plan ? plan.noCv : !hasApprovalCv;
  // lastFailedCvDownload : percobaan email terakhir berstatus failed dengan pesan galat soal berkas CV
  // (cocok regex "gagal diunduh|gagal dilampirkan|cv_attachment_unavailable" di src/lib/emailApply.ts).
  const lastFailedCvDownload = isCvAttachmentFailure(job);
  // missingCv : alasan untuk menampilkan centang "kirim tanpa CV" dan menahan tombol submit sampai dicentang.
  // Dua penyebab digabung dengan OR: memang tidak ada CV, ATAU CV ada tetapi gagal diunduh pada percobaan lalu.
  const missingCv = planNoCv || lastFailedCvDownload;
  // retryWithCv : CV ada (planNoCv false) tetapi gagal diunduh -> tampilkan tombol "Coba kirim ulang (tetap wajib CV)"
  // yang TIDAK memakai allowWithoutCv, sehingga pengguna tidak dipaksa memilih "tanpa CV" hanya karena gangguan sementara.
  // Percobaan terakhir hanya gagal mengunduh CV yang ada: sediakan ulangi-dengan-CV tanpa memaksa memilih kirim tanpa CV (BS-U4-03).
  const retryWithCv = canRetryWithCv({ planNoCv, lastFailedCvDownload });

  // ---- Label masa berlaku persetujuan ("sampai 9 Des, 14.30"); kosong bila tanggal tidak ada atau tidak terbaca. ----
  // new Date("teks ISO") menghasilkan objek tanggal; teks rusak menghasilkan Invalid Date yang getTime()-nya NaN,
  // karena itu dicek Number.isFinite di bawah.
  const expires = approval.expires_at ? new Date(approval.expires_at) : null;
  // toLocaleString("id-ID", {...}) memformat tanggal gaya Indonesia: tanggal angka, bulan singkat, jam dan menit 2 digit.
  const expiresLabel = expires && Number.isFinite(expires.getTime())
    ? expires.toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) // format tanggal Indonesia: tanggal, bulan singkat, jam, menit
    : ""; // bila tanggal tidak sah, kosong

  // ---- Ringkasan lampiran yang SUDAH terkirim (dari log worker), hanya bila persetujuan sudah dipakai ----
  // sentText    : "CV (...), Cover letter (PDF)" bila ada yang terlampir.
  // notSentText : daftar yang direncanakan tetapi tidak terlampir (mis. dilepas karena melewati batas 20 MB).
  const sentText = used && sent && sent.attached.length > 0 ? describeSentAttachments(sent) : "";
  const notSentText = used && sent ? describeNotAttached(sent) : ""; // teks lampiran yang tidak terkirim, hanya bila sudah terkirim

  /**
   * Inti pengiriman: memasukkan tugas email_apply ke antrean lewat backend.
   *
   * @param options  `{ allowWithoutCv: true }` untuk mengizinkan email tanpa CV, atau `undefined` (CV tetap wajib).
   *                 Tipe gabungan `A | undefined` = hanya dua kemungkinan itu.
   * @param isRetry  true bila ini tombol "Coba kirim ulang (tetap wajib CV)"; hanya memengaruhi spinner tombol.
   *
   * Langkah: (1) nyalakan sending dan kosongkan error; (2) enqueueEmailApply(approval, email, options) memvalidasi
   * alamat dan id, lalu POST /api/automation/queue; (3) sukses -> toast, tutup konfirmasi, panggil onQueued(id)
   * agar induk menandai "dalam antrean"; gagal -> tampilkan pesan dari describeQueueError dan tutup konfirmasi
   * supaya pesan galat terlihat dan pengguna bisa mencoba lagi; (4) `finally` selalu mematikan sending/retrying.
   *
   * Padanan Laravel: seperti Controller::store() yang melakukan `AutomationQueue::create([...])` / `dispatch()`.
   * Yang tersimpan di server hanya id persetujuan dan alamat email; id lowongan dan lamaran diisi backend dari baris
   * persetujuan itu sendiri, dan nilai `approved` dari klien sengaja tidak pernah dikirim.
   *
   * Kalau diubah: bila changeConfirmation(false) di `catch` dihapus, kotak konfirmasi tetap terbuka dan pesan galat
   * tertutup di bawah tombol; bila onQueued dihapus, kartu tidak berubah menjadi "dalam antrean" sampai halaman memuat ulang data.
   */
  // KONSEP: memasukkan tugas email_apply ke antrean lewat enqueueEmailApply (src/services/emailApplyService.ts). Parameter options { allowWithoutCv: true } hanya dikirim bila pengguna sudah menyatakan setuju tanpa CV; isRetry hanya menandai tombol mana yang memutar spinner.
  // Bila gagal: pesan dari describeQueueError, konfirmasi ditutup, tugas tidak diantre. Kalau diubah: bila finally dihapus, tombol tetap mati setelah galat.
  const enqueue = async (options: { allowWithoutCv: true } | undefined, isRetry: boolean) => {
    setSending(true); // tandai sedang mengantre
    setRetrying(isRetry); // tandai apakah ini ulang dengan CV
    setError(""); // hapus galat lama
    try { // antrean bisa gagal
      await enqueueEmailApply(approval, email, options); // POST ke backend; await menunggu hasil
      toast.success("Email masuk antrean. Agen akan memprosesnya."); // beri tahu pengguna
      changeConfirmation(false); // tutup konfirmasi
      onQueued(approval.id); // beri tahu induk agar memuat ulang kartu
    // try/catch: kegagalan mengantre email tidak boleh membuat halaman berhenti.
    } catch (err) {
      setError(describeQueueError(err)); // tampilkan pesan Indonesia
      changeConfirmation(false); // tutup konfirmasi
    // finally: tombol dipulihkan pada sukses maupun gagal.
    } finally {
      setSending(false); // lepas penanda mengantre
      setRetrying(false); // lepas penanda ulang
    }
  };

  /**
   * Handler tombol "Ya, masukkan ke antrean" / "Kirim tanpa CV".
   *
   * Penjaga: `if (missingCv && !confirmNoCv) return;` menolak diam-diam bila CV tidak ada dan pengguna belum
   * mencentang konfirmasi (lapis kedua; lapis pertama tombolnya `disabled`). Bila lolos, kirim { allowWithoutCv: true }
   * HANYA kalau CV memang hilang DAN sudah dicentang; selain itu `undefined` sehingga server tetap mewajibkan CV.
   *
   * Kalau diubah: mengganti kondisi `missingCv && confirmNoCv` menjadi `confirmNoCv` saja akan mengirim
   * allow_without_cv meski CV sebenarnya ada, bila centang sempat menyala.
   */
  const submit = async () => {
    if (missingCv && !confirmNoCv) return; // tanpa CV dan belum ada centang: berhenti
    await enqueue(missingCv && confirmNoCv ? { allowWithoutCv: true } : undefined, false); // bila tanpa CV dan sudah dicentang kirim dengan allowWithoutCv, selain itu opsi kosong
  };

  /**
   * Handler tombol "Coba kirim ulang (tetap wajib CV)". Penjaga: hanya jalan bila retryWithCv benar dan tombol
   * utama memang aktif (state.enabled). Memanggil enqueue(undefined, true): `undefined` berarti tanpa allowWithoutCv,
   * `true` menandai ini percobaan ulang (spinner di tombol ini).
   */
  // Tanpa allowWithoutCv: bila CV masih gagal diunduh, server atau worker menolak dan email tidak terkirim.
  const retryKeepingCv = async () => {
    if (!retryWithCv || !state.enabled) return; // hanya bila memang boleh mengulang dengan CV
    await enqueue(undefined, true); // antre ulang tanpa melonggarkan syarat CV
  };

  // ---- Struktur JSX di bawah (JSX = HTML di dalam JavaScript; padanan Blade template). ----
  // Seluruh panel dibungkus satu <div> bertepi. Isinya berurutan:
  //   1. <button> kepala: ikon surat + judul "Opsi lain: Kirim lewat Email" + lencana (sudah dipakai / dalam
  //      antrean / mode uji) + tanda panah. Mengklik tombol ini membalik `open` (setOpen((o) => !o): bentuk fungsi
  //      supaya memakai nilai terbaru, bukan nilai render lama).
  //   2. Baris "Terkirim dengan lampiran: ..." hanya bila ada ringkasan lampiran terkirim (sentText).
  //   3. Hanya bila open: blok isi panel:
  //        a. penjelasan EMAIL_APPLY_EXPLANATION + masa berlaku;
  //        b. petunjuk mode uji (bila testMode dan belum dipakai);
  //        c. <details> berisi surat yang disetujui (cover_letter) dalam <pre> agar baris baru terjaga;
  //        d. daftar "Lampiran yang akan dikirim" dan peringatannya (hanya bila plan ada dan belum dipakai);
  //        e. kolom email rekruter (<input> terkendali: value dari state `email`, onChange mengisi state)
  //           beserta tombol saran dan <datalist> (autocomplete native browser);
  //        f. status Gmail tiga cabang: terhubung / belum terhubung (+ tombol Hubungkan Gmail) / tidak diketahui;
  //        g. pesan alasan (state.message) dan galat (error);
  //        h. cabang akhir `confirming ? kotak konfirmasi : tombol awal`.
  // Pola JSX yang sering muncul: `{kondisi && <X/>}` = tampilkan X hanya bila kondisi benar (seperti @if),
  // `{cond ? <A/> : <B/>}` = if/else, `{daftar.map((x) => <li key=.../>)}` = @foreach (atribut key wajib
  // unik agar React tahu baris mana yang berubah), `<>...</>` = pembungkus tanpa elemen HTML (Fragment).
  // Kelas seperti "px-3 py-2 rounded-lg" adalah utilitas Tailwind CSS (gaya langsung di class, bukan file CSS terpisah).
  return (
    // Wadah (kelas Tailwind).
    <div className="mt-3 rounded-xl border-2 border-black/[8%] bg-black/[2%]">
      {/* Tombol pembuka panel (ikon, judul, penanda, panah); onClick membalik open; aria-expanded memberi tahu pembaca layar. */}
      {/* Jenis button (bukan submit form). Saat diklik: () => setOpen((o) => !o). Atribut aksesibilitas untuk pembaca layar. Kelas tampilan (Tailwind CSS). */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left"
      >
        {/* Teks judul tombol dan penanda status. */}
        <span className="inline-flex flex-wrap items-center gap-2 text-xs font-semibold">
          {/* Ikon surat dan judul opsi. */}
          <Mail className="h-4 w-4 text-[#0A5BE0]" /> Opsi lain: Kirim lewat Email
          {/* Penjelasan untuk lowongan yang meminta lamaran ke email. */}
          <span className="font-normal text-muted-foreground">(untuk lowongan yang meminta lamaran ke email rekruter)</span>
          {/* Penanda "sudah dipakai" bila email sudah terkirim. */}
          {state.block === "used" && <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-green-100 text-green-700">sudah dipakai</span>}
          {/* Penanda "dalam antrean" bila tugas email menunggu. */}
          {(state.block === "queued") && <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">dalam antrean</span>}
          {/* Penanda mode uji (kirim sungguhan dimatikan), tidak tampil bila sudah dipakai. */}
          {testMode && state.block !== "used" && (
            // Teks sebaris (penanda tes email-test-mode; kelas Tailwind).
            <span data-testid="email-test-mode" className="text-xs font-medium px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">{EMAIL_TEST_MODE_LABEL}</span>
          )}
        </span>
        {/* Panah naik atau turun sesuai open. */}
        {open ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
      </button>

      {/* Ringkasan lampiran yang terkirim, hanya bila ada. */}
      {sentText && (
        // Paragraf (penanda tes email-sent-attachments; kelas Tailwind).
        <p data-testid="email-sent-attachments" className="px-3 pb-2.5 -mt-1 text-xs text-muted-foreground flex gap-1.5">
          {/* Ikon klip. */}
          <Paperclip className="h-3.5 w-3.5 mt-0.5 shrink-0" />
          {/* Teks lampiran terkirim dan tidak terlampir. */}
          <span>
            {/* Pesan sukses: menyebut lampiran yang ikut terkirim bersama surat. */}
            Terkirim dengan lampiran: {sentText}.
            {/* Daftar yang tidak terlampir, hanya bila ada. */}
            {notSentText && <> Tidak terlampir: {notSentText}.</>}
          </span>
        </p>
      )}

      {/* Isi panel, hanya saat dibuka. */}
      {open && (
        // Wadah (kelas Tailwind).
        <div className="px-3 pb-3 space-y-3 border-t-2 border-black/[6%] pt-3">
          {/* Penjelasan cara kerja kirim lewat email. */}
          <p className="text-xs text-muted-foreground leading-relaxed flex gap-1.5">
            {/* Ikon perisai. */}
            <ShieldCheck className="h-3.5 w-3.5 mt-0.5 shrink-0 text-[#0A5BE0]" />
            {/* Teks penjelasan dan batas waktu persetujuan. */}
            <span>
              {/* Penjelasan standar. */}
              {EMAIL_APPLY_EXPLANATION}
              {/* Batas waktu persetujuan, hanya bila ada. */}
              {expiresLabel && <> Persetujuan ini berlaku sampai {expiresLabel}.</>}
            </span>
          </p>

          {/* Petunjuk mode uji, hanya bila aktif dan belum dipakai. */}
          {testMode && state.block !== "used" && (
            // Paragraf (pesan status (role status); kelas Tailwind).
            <p role="status" className="text-xs text-amber-800 bg-amber-50 border-2 border-amber-200 rounded-lg p-2">{EMAIL_TEST_MODE_HINT}</p>
          )}

          {/* Pratinjau isi email (surat yang disetujui), bisa dilipat. */}
          <details className="rounded-lg border-2 border-black/[8%] bg-white">
            {/* Judul lipatan. */}
            <summary className="cursor-pointer select-none px-3 py-2 text-xs font-medium">Isi email (surat yang kamu setujui)</summary>
            {/* Isi surat apa adanya (pre mempertahankan baris baru). */}
            <pre className="px-3 pb-3 pt-1 text-xs whitespace-pre-wrap font-sans text-muted-foreground max-h-60 overflow-auto">{approval.cover_letter}</pre>
          </details>

          {/* Rencana lampiran, hanya bila ada dan email belum dipakai. */}
          {plan && !used && (
            // Wadah (penanda tes email-attachments; kelas Tailwind).
            <div data-testid="email-attachments" className="rounded-lg border-2 border-black/[8%] bg-white p-3 space-y-2">
              {/* Judul rencana lampiran. */}
              <p className="text-xs font-semibold flex items-center gap-1.5"><Paperclip className="h-3.5 w-3.5 text-[#0A5BE0]" /> Lampiran yang akan dikirim</p>
              {/* Daftar lampiran yang akan dikirim. */}
              <ul className="space-y-1 text-xs">
                {/* Satu butir per lampiran. */}
                {plan.items.map((item) => (
                  // Butir daftar (key unik untuk React; kelas Tailwind).
                  <li key={item.kind} data-testid={`email-attachment-${item.kind}`} className="break-all">{item.label}</li>
                ))}
              </ul>
              {/* Peringatan lampiran (mis. CV belum diunggah). */}
              {plan.warnings.map((w) => (
                // Paragraf (pesan status (role status); key unik untuk React; kelas Tailwind).
                <p key={w.code + w.kind} role="status" data-testid={`email-attachment-warning-${w.code}`} className="text-xs text-amber-800 bg-amber-50 border-2 border-amber-200 rounded-lg p-2">
                  {/* Isi peringatan. */}
                  {w.message}{" "}
                  {/* Tautan ke Profil, kecuali bila peringatan tentang CV pada persetujuan. */}
                  {w.code === "cv_not_on_approval" ? null : (
                    // Tautan router (kelas Tailwind).
                    <Link to="/profile" className="font-semibold underline underline-offset-2">
                      {/* Teks tautan sesuai jenis peringatan. */}
                      {w.code === "no_cv" ? "Unggah CV di Profil" : "Buka Profil"}
                    </Link>
                  )}
                </p>
              ))}
              {/* Catatan batas total lampiran. */}
              <p className="text-xs text-muted-foreground">Total lampiran dibatasi 20 MB. Bila lebih, dokumen opsional dilepas lebih dulu, lalu PDF surat; CV tidak pernah dilepas.</p>
            </div>
          )}

          {/* Kolom alamat email rekruter. */}
          <div>
            {/* Label kolom. */}
            <label htmlFor={`${uid}-to`} className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">
              {/* Label kolom alamat email tujuan rekruter. */}
              Email rekruter (tujuan)
            </label>
            {/* Input email: controlled input (value dari state email); onChange menyimpan ketikan, menutup konfirmasi, dan menghapus galat; list menghubungkan ke daftar saran. */}
            {/* ID elemen (dipakai label atau aria). Jenis input: email. Nilai terkendali dari state: email. Saat isian berubah: (e) => { setEmail(e.target.value); changeConfirmation(f.... Teks petunjuk saat kosong. Atribut aksesibilitas untuk pembaca layar. Kelas tampilan (Tailwind CSS). */}
            <input
              id={`${uid}-to`}
              type="email"
              inputMode="email"
              autoComplete="off"
              value={email}
              onChange={(e) => { setEmail(e.target.value); changeConfirmation(false); setError(""); }}
              placeholder="hrd@perusahaan.com"
              aria-invalid={!!state.emailError}
              list={suggestions.length > 0 ? `${uid}-sugg` : undefined}
              className="mt-1 w-full h-10 rounded-lg bg-white border-2 border-black/[10%] px-3 text-sm focus:border-[#0A5BE0]/50 focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/10 aria-[invalid=true]:border-red-400"
            />
            {/* Saran alamat dari lowongan, hanya bila ada. */}
            {suggestions.length > 0 && (
              // Wadah (kelas Tailwind).
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                {/* Keterangan saran. */}
                <span>Ditemukan di lowongan:</span>
                {/* Satu tombol per saran; klik mengisi alamat. */}
                {suggestions.map((s) => (
                  // Tombol (key unik untuk React; bisa diklik; kelas Tailwind).
                  <button key={s} type="button" onClick={() => { setEmail(s); changeConfirmation(false); setError(""); }} className="px-2 py-0.5 rounded-md border-2 border-black/[8%] bg-white hover:border-[#0A5BE0]/40 hover:text-[#0A5BE0]">{s}</button>
                ))}
                {/* Daftar saran untuk input (datalist). */}
                <datalist id={`${uid}-sugg`}>{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
              </div>
            )}
            {/* Galat alamat email, hanya bila ada. */}
            {state.emailError && <p className="mt-1 text-xs text-red-600 flex items-center gap-1" role="alert"><AlertCircle className="h-3 w-3 shrink-0" /> {state.emailError}</p>}
          </div>

          {/* Status koneksi Gmail. */}
          <p className="text-xs flex items-center gap-1.5">
            {/* Tiga keadaan: terhubung, belum terhubung, atau tidak diketahui. */}
            {gmailConnected === true ? (
              // Teks sebaris (kelas Tailwind).
              <span className="inline-flex items-center gap-1 text-green-700"><CheckCircle2 className="h-3.5 w-3.5" /> Gmail terhubung</span>
            // Belum tersambung (bukan sekadar belum diketahui): tampilkan ajakan menyambungkan.
            ) : gmailConnected === false ? (
              // Fragment: pembungkus tanpa elemen HTML.
              <>
                {/* Tulisan Gmail belum terhubung. */}
                <span className="inline-flex items-center gap-1 text-amber-800"><AlertCircle className="h-3.5 w-3.5" /> Gmail belum terhubung.</span>
                {/* Tombol Hubungkan Gmail, hanya bila pengguna login. */}
                {user?.id && (
                  // Tombol.
                  // Jenis button (bukan submit form). Saat diklik: handleConnectGmail. Mati bila: connectingGmail. Kelas tampilan (Tailwind CSS).
                  <button
                    type="button"
                    onClick={handleConnectGmail}
                    disabled={connectingGmail}
                    className="inline-flex min-h-11 items-center font-semibold text-[#0A5BE0] hover:underline disabled:opacity-60"
                  >
                    {/* Teks tombol sesuai keadaan. */}
                    {connectingGmail ? "Membuka..." : "Hubungkan Gmail"}
                  </button>
                )}
              </>
            // Cabang kalau kondisi di atas salah.
            ) : (
              // Teks sebaris (kelas Tailwind).
              <span className="inline-flex items-center gap-1 text-muted-foreground"><AlertCircle className="h-3.5 w-3.5" /> Status Gmail tidak diketahui.</span>
            )}
          </p>

          {/* Pesan keadaan panel (mis. alasan tombol mati), hanya bila ada dan tidak bentrok dengan galat alamat. */}
          {state.message && !state.emailError && (
            // Paragraf (pesan status (role status); kelas Tailwind).
            <p className="text-xs text-amber-800 bg-amber-50 border-2 border-amber-200 rounded-lg p-2" role="status">{state.message}</p>
          )}
          {/* Galat panel, hanya bila ada. */}
          {error && <p className="text-xs text-red-600 bg-red-50 border-2 border-red-100 rounded-lg p-2" role="alert">{error}</p>}

          {/* Bila confirming tampil kotak konfirmasi; selain itu tombol Kirim lewat Email. */}
          {confirming ? (
            // Wadah (kelas Tailwind).
            <div className="rounded-lg border-2 border-[#0A5BE0]/30 bg-[#0A5BE0]/[4%] p-3 space-y-2">
              {/* Ringkasan yang akan dikirim. */}
              <p className="text-xs leading-relaxed">
                {/* Peringatan: surat yang disetujui dikirim apa adanya dan tidak bisa ditarik kembali. */}
                Masukkan ke antrean: surat yang disetujui akan dikirim apa adanya ke <b className="break-all">{email.trim()}</b> untuk lowongan
                {/* Nama lowongan dan perusahaan dicetak tebal agar pengguna tahu surat untuk lowongan mana. */}
                {" "}<b>{approval.job_title ?? "ini"}</b>{approval.company ? <> di <b>{approval.company}</b></> : null}. Email yang sudah terkirim tidak bisa ditarik kembali.
              </p>
              {/* Pengirim email (akun Gmail). */}
              <p data-testid="email-confirm-sender" className="text-xs leading-relaxed">
                {/* Komponen b. */}
                <b>Pengirim:</b> {gmailEmail
                  // Alamat pengirim diketahui: tampilkan tebal.
                  ? <b className="break-all">{gmailEmail}</b>
                  // Tidak diketahui: minta pengguna menyambungkan ulang Gmail.
                  : <>akun Gmail yang terhubung (sambungkan ulang Gmail di Pengaturan agar alamat pengirim tampil di sini)</>}.
              </p>
              {/* Ringkasan lampiran, hanya bila ada rencana. */}
              {plan && (
                // Paragraf (penanda tes email-confirm-attachments; kelas Tailwind).
                <p data-testid="email-confirm-attachments" className="text-xs leading-relaxed">
                  {/* Komponen b. */}
                  <b>Lampiran:</b> {plan.items.length > 0 ? plan.items.map((i) => i.label).join(", ") : "tidak ada"}
                  {/* Peringatkan bila email akan dikirim tanpa CV. */}
                  {plan.noCv ? <> (tanpa CV)</> : null}.
                </p>
              )}
              {/* Catatan bila unduhan CV pernah gagal. */}
              {lastFailedCvDownload && !planNoCv && (
                // Paragraf (penanda tes email-confirm-cv-retry-note; kelas Tailwind).
                <p data-testid="email-confirm-cv-retry-note" className="text-xs text-amber-800 bg-amber-50 border-2 border-amber-200 rounded-lg p-2">
                  {/* Galat unduhan CV dan saran perbaikannya, bila percobaan sebelumnya gagal. */}
                  Percobaan sebelumnya gagal mengunduh berkas CV. {EMAIL_CV_RETRY_HINT} Kamu juga bisa mengunggah ulang CV di{" "}
                  {/* Tautan router (kelas Tailwind). */}
                  <Link to="/profile" className="font-semibold underline underline-offset-2">Profil</Link>{" "}
                  {/* Lanjutan saran: unggah ulang CV, atau kirim tanpa CV dengan konfirmasi. */}
                  lalu mengajukan draf baru, atau centang di bawah untuk tetap mengirim tanpa CV.
                </p>
              )}
              {/* Kotak centang "kirim tanpa CV", hanya bila CV tidak ada. */}
              {missingCv && (
                // Label (kelas Tailwind).
                <label className="flex min-h-11 items-center gap-2 text-xs leading-relaxed">
                  {/* Checkbox tanpa CV; nilainya state confirmNoCv. */}
                  {/* Penanda untuk tes otomatis. Jenis input: checkbox. Status centang: confirmNoCv. Saat isian berubah: (e) => setConfirmNoCv(e.target.checked). Kelas tampilan (Tailwind CSS). */}
                  <input
                    data-testid="email-confirm-no-cv"
                    type="checkbox"
                    checked={confirmNoCv}
                    onChange={(e) => setConfirmNoCv(e.target.checked)}
                    className="h-4 w-4 shrink-0 accent-[#0A5BE0]"
                  />
                  {/* Label konfirmasi: pengguna mengakui lamaran dikirim tanpa CV. */}
                  Saya sadar lamaran ini akan dikirim tanpa CV.
                </label>
              )}
              {/* Baris tombol konfirmasi. */}
              <div className="flex flex-wrap gap-2">
                {/* Tombol ulangi dengan CV, hanya bila boleh mengulang. */}
                {/* Tombol. */}
                {/* Jenis button (bukan submit form). */}
                {/* Penanda untuk tes otomatis. */}
                {/* Saat diklik: retryKeepingCv. */}
                {/* Mati bila: sending || !state.enabled. Kelas tampilan: Tailwind CSS. */}
                {retryWithCv && (
                  <button
                    type="button"
                    data-testid="email-confirm-retry-with-cv"
                    onClick={retryKeepingCv}
                    disabled={sending || !state.enabled}
                    className="min-h-11 px-4 rounded-lg bg-[#0A5BE0] text-white text-sm font-semibold hover:bg-[#0256d3] disabled:opacity-60 inline-flex items-center gap-1.5"
                  >
                    {/* Spinner dan label tombol ulang. */}
                    {sending && retrying && <Loader2 className="h-3.5 w-3.5 animate-spin" />} {EMAIL_CV_RETRY_LABEL}
                  </button>
                )}
                {/* Tombol utama: submit memasukkan ke antrean; mati bila mengirim, tombol mati, atau tanpa CV belum dicentang. */}
                {/* Jenis button (bukan submit form). Saat diklik: submit. Mati bila: sending || !state.enabled || (missingCv && !confirmNoCv.... Kelas tampilan (Tailwind CSS). */}
                <button
                  type="button"
                  onClick={submit}
                  disabled={sending || !state.enabled || (missingCv && !confirmNoCv)}
                  className={`min-h-11 px-4 rounded-lg text-sm font-semibold disabled:opacity-60 inline-flex items-center gap-1.5 ${
                    retryWithCv ? "border-2 border-black/[8%] bg-white hover:bg-black/[4%]" : "bg-[#0A5BE0] text-white hover:bg-[#0256d3]"
                  }`}
                >
                  {/* Spinner dan label tombol sesuai keadaan. */}
                  {sending && !retrying && <Loader2 className="h-3.5 w-3.5 animate-spin" />} {retryWithCv ? "Kirim tanpa CV" : "Ya, masukkan ke antrean"}
                </button>
                {/* Tombol Batal: menutup konfirmasi. */}
                <button type="button" onClick={() => changeConfirmation(false)} disabled={sending} className="min-h-11 px-4 rounded-lg border-2 border-black/[8%] bg-white text-sm hover:bg-black/[4%]">Batal</button>
              </div>
            </div>
          // Cabang kalau kondisi di atas salah.
          ) : (
            // Tombol.
            // Jenis button (bukan submit form). Saat diklik: () => changeConfirmation(true). Mati bila: !state.enabled. Kelas tampilan (Tailwind CSS).
            <button
              type="button"
              onClick={() => changeConfirmation(true)}
              disabled={!state.enabled}
              className="min-h-11 px-4 rounded-lg bg-[#0A5BE0] text-white text-sm font-semibold hover:bg-[#0256d3] transition disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
            >
              {/* Ikon surat dan teks tombol. */}
              <Mail className="h-3.5 w-3.5" /> Kirim lewat Email
            </button>
          )}
        </div>
      )}
    </div>
  );
}

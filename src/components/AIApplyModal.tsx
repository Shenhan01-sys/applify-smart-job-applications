/**
 * AIApplyModal.tsx - jendela (modal) "Lamar dengan AI" di halaman Lowongan.
 *
 * PERAN FILE
 * Modal ini muncul ketika pengguna menekan "Lamar dengan AI" pada kartu lowongan. Di sinilah seluruh langkah sisi
 * pengguna SEBELUM persetujuan dikerjakan: memeriksa kelengkapan profil dan sisa kuota, mencari draf lama untuk
 * lowongan yang sama, membuat draf surat lamaran dengan AI, menampilkan / menyunting / menulis ulang surat itu, lalu
 * mengajukannya ke antrean persetujuan. Modal ini TIDAK PERNAH mengirim lamaran. Lamaran baru dikerjakan agen sesudah
 * pengguna menekan Setujui di halaman /approvals (prinsip human-in-the-loop: manusia yang memutuskan).
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh:
 *   - src/routes/jobs.tsx. Modal dirender bila `showApplyModal && selectedJob`, dan props serta callback-nya (onClose,
 *     onSuccess, onDraftCreated) dioper dari sana. Menutup modal berarti induk berhenti merender komponen ini.
 * Memanggil:
 *   - src/services/aiApplicationService.ts: Supabase Edge Function `generate-application` (AI di sisi server, memotong
 *     kuota) dan tabel `ai_applications` (baca draf lama, simpan surat yang disunting).
 *   - src/services/approvalService.ts -> src/services/automationApi.ts -> backend Fastify (rute /api/approvals) untuk
 *     antrean persetujuan; src/services/automationQueue.ts -> POST /api/queue/apply untuk "Isi Formulir Saja".
 *   - src/services/profileService.ts + src/lib/onboarding.ts: cek profil lengkap. supabase.rpc("get_quota_status") dan
 *     tabel `subscriptions`: sisa kuota dan paket (free / pro).
 *   - src/lib/*.ts: logika murni tanpa React (kanal lamaran, penanda sudah dilamar, saring skill, teks kemajuan, dan
 *     seterusnya) yang dipisah supaya bisa diuji dengan `node --test`. Komponen ini hanya merangkai hasilnya.
 * Sesudah modal: draf yang diajukan muncul di /approvals (src/routes/approvals.tsx). Tombol "Periksa sekarang" membuka
 * halaman itu dengan parameter alamat `periksa=<id persetujuan>`.
 *
 * ANALOGI LARAVEL
 * Satu file ini = view Blade + controller kecil yang digabung. Komponen React ~ Blade component; props ~ atribut
 * komponen (`<x-modal :job-id="$id" />`); state ~ properti publik komponen Livewire: kalau nilainya berubah, tampilan
 * diperbarui otomatis, tanpa memuat ulang halaman. Setiap `await xxxService.metode()` ~ memanggil Service/Repository
 * (Eloquent atau HTTP client), dan `toast.success(...)` ~ `session()->flash(...)` yang tampil sebagai notifikasi.
 *
 * DAFTAR ISI (urut kemunculan di file)
 *   - Impor library dan modul internal (lihat catatan per impor)
 *   - AIApplyModalProps: kontrak props (data yang dioper induk)
 *   - QuotaState, ExistingDraft, ProfileCheck: bentuk data state
 *   - AIApplyModal: komponen utama
 *       * state (useState) dan nilai turunan (canApply, editable, quotaText, ...)
 *       * checkProfile, loadExistingDraft, loadQuota: pemuat data saat modal terbuka
 *       * useEffect pemuat awal dan useEffect penghitung detik
 *       * generate: buat draf baru (memotong 1 kuota)
 *       * regenerate / performRegenerate: tulis ulang surat (gratis, mode analyze)
 *       * handleSaveEdit / handleCancelEdit / persistPendingEdit: sunting surat
 *       * handleRequestApproval: ajukan ke antrean persetujuan (gerbang human-in-the-loop)
 *       * handleAutoApply: tugas "Isi Formulir Saja" (agen mengisi formulir tanpa menekan kirim)
 *       * tabs dan JSX: tampilan (peta lengkapnya ada di atas `return`)
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Apakah AI langsung mengirim lamaran?" Tidak. Modal hanya membuat draf dan memanggil requestApprovalForDraft
 *    (POST /api/approvals). Pengiriman baru terjadi setelah pengguna menyetujui di halaman /approvals.
 * 2. "Mengapa ada `inFlight` (useRef) padahal sudah ada state `generating`?" setState tidak berlaku seketika: nilainya
 *    baru terbaca sesudah render berikutnya, sehingga klik ganda yang sangat cepat bisa lolos. `ref.current` berubah
 *    saat itu juga, jadi klik kedua langsung ditolak. Tanpa penjaga ini dua permintaan ke server bisa terkirim.
 * 3. "Apa bedanya 'Buat draf' dengan 'Tulis ulang (gratis)'?" Buat draf memanggil Edge Function dengan mode "generate"
 *    (menyimpan draf baru dan memotong 1 kuota bulanan). Tulis ulang memakai mode "analyze" (hanya pratinjau, tidak
 *    memotong kuota); hasilnya baru disimpan ke database oleh kode di performRegenerate.
 * 4. "Mengapa tombol Buat draf mati?" Tiga penyebab, dihitung di `canApply`: kuota habis, profil belum lengkap (nama,
 *    jabatan, skill), atau lowongan / perusahaan sudah dilamar dan diblokir server. Tujuannya satu: kuota AI tidak
 *    terbuang untuk draf yang pasti sia-sia.
 * 5. "Bagaimana kalau sisa kuota gagal dimuat?" Nilainya dianggap tidak diketahui (null), bukan 0 atau 10. Tombol tidak
 *    diblokir karena penegak batas yang sebenarnya adalah Edge Function di server (menjawab galat bila kuota habis).
 */

// React (library UI). Yang diimpor di sini disebut "hook": fungsi khusus yang hanya boleh dipanggil di tingkat atas
// sebuah komponen. Penjelasan konsep React, cukup sekali di sini:
// - Komponen = fungsi yang mengembalikan JSX (HTML di dalam JavaScript). `AIApplyModal` di bawah adalah komponen; ia
//   dipakai seperti tag HTML (`<AIApplyModal jobId="..." />`). Props = argumen komponen (atribut tag), dioper induknya.
// - Render ulang = fungsi komponen dipanggil lagi dari atas, lalu React membandingkan JSX baru dengan yang lama dan
//   hanya mengubah bagian layar yang berbeda. Variabel biasa (let / const) di dalam komponen TIDAK diingat antar render;
//   yang diingat hanya state dan ref.
// - useState(awal): menghasilkan pasangan [nilai, setNilai]. Memanggil setNilai(baru) menyimpan nilai itu dan
//   menjadwalkan render ulang. Nilai baru terbaca pada render berikutnya, bukan di baris kode sesudahnya.
// - useRef(awal): kotak { current: ... } yang bertahan antar render. Mengubah .current TIDAK memicu render ulang
//   (beda dengan state), dan perubahannya langsung terbaca.
// - useEffect(fungsi, [dependensi]): menjalankan `fungsi` SESUDAH layar tampil, lalu mengulanginya hanya bila salah satu
//   nilai di array dependensi berubah. Array kosong [] = sekali saat komponen muncul. Fungsi yang dikembalikan
//   `fungsi` adalah pembersih (cleanup) yang jalan sebelum efek berikutnya atau saat komponen hilang (mirip
//   mematikan timer / unsubscribe).
// - useCallback(fungsi, [dependensi]): menyimpan FUNGSI antar render; identitasnya baru hanya bila dependensi berubah.
//   Penting karena React membandingkan dependensi dengan ===, dan fungsi yang dibuat ulang tiap render selalu dianggap
//   berbeda.
// - useMemo(() => hitung, [dependensi]): menyimpan HASIL hitungan antar render dan menghitung ulang hanya bila
//   dependensi berubah (mirip Cache::remember dengan kunci dependensi).
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
// TanStack Router: pustaka routing halaman (satu file per halaman di src/routes). `<Link to="/approvals">` ~
// `<a href="{{ route('approvals') }}">` di Blade, tetapi berpindah halaman di sisi browser tanpa memuat ulang seluruh
// halaman (SPA). Dipakai untuk tautan ke /applications, /approvals, /profile, dan /settings.
import { Link } from "@tanstack/react-router";
// Klien Supabase (satu instance bersama). Alias `@/` menunjuk ke folder src/ (diatur di konfigurasi Vite). Dipakai di
// sini untuk `supabase.auth.getUser()` (~ Auth::user()), `supabase.rpc(...)` (memanggil fungsi SQL di Postgres), dan
// `supabase.from("tabel").select()` (~ Eloquent: Model::query()->select()).
import { supabase } from "@/lib/supabase";
// Service untuk tabel `ai_applications` (draf lamaran) dan Edge Function `generate-application` (~ kelas Service /
// Repository di Laravel). `type AIApplicationData` adalah impor tipe saja: modifier `type` membuatnya hilang saat build
// dan hanya dipakai pemeriksa TypeScript (bentuk satu baris tabel ai_applications).
import { aiApplicationService, type AIApplicationData } from "@/services/aiApplicationService";
// Service antrean agen: `enqueueAutoApply(jobId)` mengirim POST /api/queue/apply ke backend Fastify. Dipakai tombol
// "Isi Formulir Saja" di footer (handleAutoApply).
import { automationQueue } from "@/services/automationQueue";
// Service persetujuan (antrean human-in-the-loop), diimpor per nama:
// - APPROVAL_COVER_SYNC_FAILED: kalimat peringatan bila surat gagal disinkronkan ke antrean Persetujuan.
// - describeApprovalError: mengubah galat pengajuan menjadi kalimat untuk pengguna.
// - getPendingApprovalFor: mencari persetujuan berstatus pending milik satu draf (GET /api/approvals/pending).
// - requestApprovalForDraft: mengajukan draf ke antrean (POST /api/approvals); idempoten, tidak membuat dobel.
// - syncPendingApprovalCoverLetter: menyamakan surat di antrean dengan surat yang baru disunting (PATCH).
import {
  APPROVAL_COVER_SYNC_FAILED,
  describeApprovalError,
  getPendingApprovalFor,
  requestApprovalForDraft,
  syncPendingApprovalCoverLetter,
} from "@/services/approvalService";
// Service profil: `getSummary(userId)` menghitung isi profil (nama, jabatan, jumlah skill / pengalaman / pendidikan)
// lewat beberapa query Supabase paralel. Dipakai checkProfile.
import { profileService } from "@/services/profileService";
// Mengurai jawaban RPC `get_quota_status` (JSON { used, quota, remaining, ... }) menjadi objek kuota yang rapi. Dipakai
// loadQuota.
import { parseQuotaStatus } from "@/lib/quotaStatus";
// Teks nama model AI untuk layar. aiPlanLabel(tier) = "AI paket Free" / "AI paket Pro"; formatModelUsed(raw) mengubah
// slug seperti "gemini:gemini-3.5-flash-lite" menjadi nama ramah (atau null); modelDisplay = nama model bila diketahui,
// kalau tidak label paket. Alasannya: sebelum draf ada, layar tidak boleh mengklaim model tertentu.
import { aiPlanLabel, formatModelUsed, modelDisplay } from "@/lib/modelLabel";
// describeError(err, cadangan): mengubah galat apa pun (Supabase, jaringan, Edge Function) menjadi kalimat Indonesia
// yang ramah. Parameter kedua = kalimat cadangan bila jenis galatnya tidak dikenal.
import { describeError } from "@/lib/authErrors";
// Aturan "satu lowongan, satu lamaran aktif" (sama dengan penjaga di Edge Function). canStartNewDraft(status) hanya
// true bila status lamaran lama adalah "closed". Dua konstanta lainnya adalah teks toast dan teks penjelasan.
import { ACTIVE_APPLICATION_HINT, REUSED_DRAFT_NOTICE, canStartNewDraft } from "@/lib/activeApplication";
// applyBlockers(ringkasanProfil) mengembalikan daftar hal wajib yang belum diisi (nama, jabatan, skill). Kosong = profil
// siap memakai kuota AI.
import { applyBlockers } from "@/lib/onboarding";
// src/lib/matchScore.ts (logika murni): displaySkillGaps = saring daftar "skill yang kurang" dari model;
// highlightedSkills = saring dan potong (maks 8) skill yang disorot, hanya skill yang ada di profil; matchCaption =
// teks "3 dari 5 skill cocok"; JobMatch = tipe hasil skor kecocokan.
import { displaySkillGaps, highlightedSkills, matchCaption, type JobMatch } from "@/lib/matchScore";
// Klasifikasi kanal lamaran (src/lib/applyChannel.ts), konsisten dengan backend/services/apply-channel.ts. Dari URL dan
// platform lowongan ditentukan kanalnya (ATS publik, email, portal berlogin, web lain) dan apakah butuh Ekstensi
// Browser. Dipakai untuk memilih teks, tombol, dan apakah "Isi Formulir Saja" ditampilkan.
import { classifyJobChannel, needsBrowserExtension, runsExtensionFirst } from "@/lib/applyChannel";
// safeExternalHref(url): hanya mengizinkan alamat http / https untuk dipakai sebagai href. Mencegah `javascript:` atau
// `data:` dari data scraper menjadi tautan berbahaya.
import { safeExternalHref } from "@/lib/jobCardData";
// src/lib/draftApproval.ts: canRequestApproval(status) = true untuk status "draft" atau "ready" (belum terkirim);
// draftToGenerated(baris) = mengubah satu baris ai_applications menjadi bentuk yang dibutuhkan layar (kolom yang kosong
// atau salah bentuk menjadi nilai kosong, bukan galat).
import { canRequestApproval, draftToGenerated } from "@/lib/draftApproval";
// Mengubah kode status lamaran ("draft", "ready", "submitted", ...) menjadi label bahasa Indonesia.
import { applicationStatusLabel } from "@/lib/statusLabels";
// Teks kemajuan saat draf dibuat ("Menyusun draf... 20 detik") dan petunjuk "layanan lambat". Murni: masukannya hanya
// jumlah detik.
import { draftProgressText, draftWaitHint } from "@/lib/draftProgress";
// Komponen anak: garis lintasan human-in-the-loop (Draf AI -> Persetujuanmu -> Antrean -> Agen isi form -> Terkirim).
import { HitlTrack } from "@/components/HitlTrack";
// Komponen anak: lencana "Sudah dilamar" / "Perusahaan sudah dilamar" / "Menunggu persetujuanmu".
import { AppliedMarkers } from "@/components/AppliedMarkers";
// appliedView(status) menghitung tampilan penanda sudah dilamar (lencana, label tombol, apakah tombol dinonaktifkan).
// JobAppliedStatus = bentuk data yang dikirim server untuk satu lowongan.
import { appliedView, type JobAppliedStatus } from "@/lib/appliedStatus";
// Komponen dialog dari shadcn/ui (dibangun di atas Radix UI, kumpulan komponen UI tanpa gaya yang aksesibel). Dialog
// mengurus overlay gelap, fokus keyboard, tombol Esc, dan tombol X bawaan di pojok kanan atas.
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
// Pembantu untuk jawaban formulir yang disiapkan agen (src/lib/answerReview.ts): LEVEL_LABEL dan SOURCE_LABEL = teks
// tingkat keyakinan (Tinggi / Sedang / Rendah) dan asal jawaban; confidenceLevel(angka 0..1) = tingkat keyakinan;
// needsAttention / countNeedingAttention = jawaban yang perlu dicek pengguna; normalizeAnswers = merapikan kolom
// `answers` (jsonb) dari server apa pun bentuknya; ApprovalAnswer = tipenya.
import {
  LEVEL_LABEL,
  SOURCE_LABEL,
  confidenceLevel,
  countNeedingAttention,
  needsAttention,
  normalizeAnswers,
  type ApprovalAnswer,
} from "@/lib/answerReview";
// sonner: pustaka notifikasi toast (kotak pesan singkat yang hilang sendiri). `toast.success / info / warning / error`
// ~ flash message di Laravel.
import { toast } from "sonner";
// Teks masa berlaku persetujuan ("24 jam"), satu sumber kebenaran di frontend (src/lib/approvalExpiry.ts).
import { APPROVAL_VALID_TEXT } from "@/lib/approvalExpiry";
// lucide-react: kumpulan ikon SVG yang dipakai sebagai komponen, mis. `<Bot className="h-5 w-5" />`.
import {
  Bot,
  ShieldCheck,
  ArrowRight,
  Loader2,
  Sparkles,
  CheckCircle2,
  Clock,
  FileText,
  Edit3,
  Target,
  Zap,
  Eye,
  AlertTriangle,
  UserCog,
} from "lucide-react";

/**
 * Kontrak props modal: data dan callback yang WAJIB / BOLEH dioper induk (src/routes/jobs.tsx). Tanda `?` = opsional;
 * `| null` = boleh bernilai null. Mirip daftar atribut yang diterima sebuah Blade component.
 */
interface AIApplyModalProps {
  // jobId = id lowongan (kolom jobs.id). jobTitle dan company = teks untuk judul modal dan isi pesan.
  jobId: string;
  jobTitle: string;
  company: string;
  // jobData = seluruh baris lowongan dari tabel jobs (bertipe any karena bentuknya bergantung sumber lowongan). Dipakai
  // untuk klasifikasi kanal (platform, external_url) dan tautan "Buka lowongan di situsnya".
  jobData: any;
  /** Per-user match for this job (lib/matchScore.ts); null when it could not be worked out. */
  match?: JobMatch | null;
  /**
   * Skill profil pengguna (profileSkillList), dibaca halaman Lowongan dengan pemuat yang sama seperti Lamaran Saya.
   * Dipakai menyaring "Skill yang Disorot" saat ditampilkan: draf lama masih memuat skill lowongan yang bukan skill
   * profil (temuan 30). null = belum dimuat atau gagal dimuat, jadi hanya penyaring frasa yang berlaku.
   */
  profileSkills?: readonly string[] | null;
  /** Penanda sudah dilamar dari server (lib/appliedStatus.ts). Dipakai memperingatkan atau memblokir SEBELUM kuota dipakai. */
  applied?: JobAppliedStatus;
  // onClose = dipanggil agar induk menutup modal. onSuccess = dipanggil setelah draf berhasil diajukan atau tugas masuk
  // antrean, supaya induk memuat ulang daftar lowongan dan kuota. Keduanya fungsi tanpa argumen dan tanpa nilai kembali.
  onClose: () => void;
  onSuccess: () => void;
  /** Dipanggil setelah draf baru dibuat (satu kuota terpakai), supaya halaman di belakang jendela membaca ulang kuotanya. */
  onDraftCreated?: () => void;
}

/**
 * Bentuk state kuota: batas bulanan (quota), terpakai (used), dan sisa (remaining). Dalam komponen state ini bernilai
 * null bila belum diketahui, tidak pernah diisi angka bawaan.
 */
interface QuotaState {
  remaining: number;
  quota: number;
  used: number;
}

/**
 * Status pencarian draf lama untuk lowongan ini. Ini "discriminated union": satu properti `state` menjadi penanda, dan
 * TypeScript otomatis menyempitkan tipenya. Contoh: hanya bila `state === "error"` properti `message` boleh dibaca.
 * Dipakai agar tombol "Buat draf" tidak muncul sebelum jawabannya pasti.
 *   checking = sedang mencari, none = tidak ada draf, found = ada draf (ditampilkan), error = pencarian gagal.
 */
type ExistingDraft =
  | { state: "checking" }
  | { state: "none" }
  | { state: "found" }
  | { state: "error"; message: string };

/**
 * Status pemeriksaan kelengkapan profil (discriminated union seperti ExistingDraft):
 *   checking = sedang diperiksa, ok = lengkap, blocked = ada yang kurang (`missing` berisi daftar kalimatnya),
 *   error = pemeriksaan gagal (`message`). Selain "ok", kuota AI tidak boleh dipakai.
 */
type ProfileCheck =
  | { state: "checking" }
  | { state: "ok" }
  | { state: "blocked"; missing: string[] }
  | { state: "error"; message: string };

/**
 * Komponen modal "Lamar dengan AI".
 *
 * Tujuan: mengantar pengguna dari lowongan ke draf surat lamaran yang sudah ditinjau dan diajukan ke antrean
 * persetujuan, tanpa pernah mengirim lamaran sendiri.
 *
 * Parameter (props, hasil destructuring): lihat AIApplyModalProps. `match = null` dan `profileSkills = null` adalah nilai
 * bawaan bila induk tidak mengirimnya.
 *
 * Nilai kembali: JSX (pohon tampilan). Peta tampilannya ada di komentar atas `return`.
 *
 * Langkah kerja (urutan hidup komponen):
 *   1. Render pertama: semua state diisi nilai awal; efek pemuat awal menjalankan loadQuota, checkProfile, dan
 *      loadExistingDraft secara paralel (tidak saling menunggu).
 *   2. Selama pencarian draf lama berjalan, layar menampilkan "Memeriksa draf..." dan tombol Buat draf disembunyikan.
 *   3a. Tidak ada draf -> layar awal; pengguna menekan "Buat draf dengan AI" -> generate().
 *   3b. Ada draf -> draf lama langsung ditampilkan (kuota tidak terpakai).
 *   4. Pengguna meninjau surat di tab, boleh menyunting atau menulis ulang (gratis).
 *   5. "Ajukan ke Persetujuan" -> handleRequestApproval(). Sesudahnya tombol berganti menjadi "Periksa sekarang".
 *
 * Kasus tepi / galat: setiap pemuat punya try/catch sendiri dan menyimpan galatnya ke state, jadi satu kegagalan tidak
 * menjatuhkan seluruh modal. Kuota atau profil yang gagal dimuat tidak pernah ditafsirkan sebagai "kosong".
 *
 * Efek samping: menulis ke tabel ai_applications (surat), memicu pemotongan 1 kuota di server (hanya saat generate),
 * membuat baris persetujuan lewat backend, mengantre tugas agen, dan memanggil callback induk.
 *
 * Kalau diubah: menghapus penjaga `canApply` membuat kuota bisa terpakai untuk profil kosong atau lowongan yang sudah
 * dilamar. Mengubah `tone: "professional"` di generate() mengubah nada surat (tipe AIApplicationInput menerima "professional",
 * "casual", "enthusiastic"). Mengubah urutan cabang di area isi mengubah layar mana yang menang bila beberapa kondisi
 * benar bersamaan (galat dan draf, misalnya).
 */
export function AIApplyModal({ jobId, jobTitle, company, jobData, match = null, profileSkills = null, applied, onClose, onSuccess, onDraftCreated }: AIApplyModalProps) {
  // Hasil klasifikasi kanal lamaran untuk lowongan ini (public_ats / email_direct / auth_portal / external_web, plus
  // apakah agen server, email, atau ekstensi didukung). `jobData ?? { id: jobId }` = pakai `{ id: jobId }` bila jobData
  // null atau undefined (operator `??` hanya menolak null / undefined, beda dengan `||` yang juga menolak 0 dan string
  // kosong). useMemo: dihitung ulang hanya bila jobData atau jobId berubah, bukan di tiap render.
  const channelInfo = useMemo(() => classifyJobChannel(jobData ?? { id: jobId }), [jobData, jobId]);
  // Penjaga klik ganda untuk tiga aksi yang punya efek di server: membuat draf (memotong kuota), mengajukan persetujuan,
  // dan mengantre tugas formulir. Disimpan di useRef, bukan state, karena nilainya harus berubah seketika dan tidak perlu
  // menggambar ulang layar. Dipakai dengan pola: `if (inFlight.current.x) return; inFlight.current.x = true; try {...}
  // finally { inFlight.current.x = false }`.
  // Penjaga sinkron: state `generating` baru berlaku sesudah render, jadi klik ganda yang cepat bisa lolos dan memicu
  // dua permintaan sekaligus. Ref berubah seketika.
  const inFlight = useRef({ generate: false, request: false, enqueue: false });
  // Dua kondisi yang membuat lowongan dikerjakan Ekstensi Browser (bukan agen server): `needsLoginExtension` = portal yang
  // butuh login (kanal auth_portal, ekstensi didukung, bukan manualOnly); `runsExtensionFirst` = ATS rawan CAPTCHA
  // (Ashby, Lever, SmartRecruiters). `needsExtension` adalah gabungannya (||). Pengaruhnya di tampilan: kotak "Jalur
  // lamaran" memberi tombol "Sambungkan ekstensi", dan "Isi Formulir Saja" disembunyikan.
  // Kalau diubah: mengganti `||` menjadi `&&` membuat ATS rawan CAPTCHA dianggap bukan kasus ekstensi.
  // STATUS REQ-061: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/extensionFirstAts.test.ts) | E2E BELUM
  // `needsExtension` = lowongan dikerjakan Ekstensi Browser: portal login (needsLoginExtension) atau ATS rawan CAPTCHA (Ashby, Lever,
  // SmartRecruiters: extensionFirst). Keduanya menyembunyikan "Isi Formulir Saja" (percobaan agen server) dan menawarkan sambungkan ekstensi.
  const needsLoginExtension = needsBrowserExtension(channelInfo);
  const needsExtension = needsLoginExtension || runsExtensionFirst(channelInfo);
  // Blok state (useState). Nama pertama = nilai saat ini, nama kedua = fungsi pengubah. Nilai dalam kurung = nilai awal.
  // `generating` = true selama generate() menunggu Edge Function (draf baru, memotong kuota); layar berganti spinner.
  const [generating, setGenerating] = useState(false);
  // (Diisi oleh useEffect penghitung di bawah.)
  // Detik sejak "Buat draf" ditekan, untuk teks kemajuan selama menunggu Edge Function. 0 saat tidak menunggu.
  const [generatingElapsed, setGeneratingElapsed] = useState(0);
  // `regenerating` = true selama "Tulis ulang (gratis)" berjalan (menonaktifkan tombol dan memutar ikon).
  const [regenerating, setRegenerating] = useState(false);
  // `confirmRewrite` = true menampilkan kotak konfirmasi sebelum surat hasil editan manual ditimpa oleh tulis ulang.
  const [confirmRewrite, setConfirmRewrite] = useState(false);
  // `enqueuing` = true selama tugas "Isi Formulir Saja" sedang dikirim ke antrean.
  const [enqueuing, setEnqueuing] = useState(false);
  // `requesting` = true selama "Ajukan ke Persetujuan" memanggil backend.
  const [requesting, setRequesting] = useState(false);
  // Id persetujuan yang menunggu untuk draf ini. `string | null` ditulis sebagai generic `useState<string | null>(null)`
  // agar TypeScript tahu tipenya (null saja tidak cukup untuk menebak). null = belum diajukan; string = sudah ada di
  // antrean. Nilai khusus "pending" dipakai bila server tidak mengembalikan id (lihat handleRequestApproval).
  const [approvalId, setApprovalId] = useState<string | null>(null);
  // Daftar jawaban formulir standar hasil persiapan backend untuk persetujuan ini; kosong sebelum diajukan.
  // Standard form answers the backend prepared for this approval, each with a confidence score.
  const [preparedAnswers, setPreparedAnswers] = useState<ApprovalAnswer[]>([]);
  // Baris draf (ai_applications) yang sedang tampil. null = belum ada draf. Hampir semua cabang tampilan bergantung pada
  // nilai ini.
  const [application, setApplication] = useState<AIApplicationData | null>(null);
  // Tab yang sedang aktif. Tipe `"cover" | "cv" | "strategy"` = hanya tiga teks itu yang sah (union literal). Nilai awal
  // "cover" = tab Surat Lamaran.
  const [activeTab, setActiveTab] = useState<"cover" | "cv" | "strategy">("cover");
  // `isEditing` = true menampilkan kolom teks (textarea) untuk menyunting surat; false menampilkan surat sebagai teks.
  const [isEditing, setIsEditing] = useState(false);
  // Isi surat yang sedang dipegang layar (bisa berbeda dari yang tersimpan di database bila pengguna baru mengetik).
  // Perbandingannya dengan application.cover_letter dipakai untuk mendeteksi "ada editan manual".
  const [editedCoverLetter, setEditedCoverLetter] = useState("");
  // Pesan galat umum (pembuatan draf, simpan surat, tulis ulang, antrean formulir). String kosong = tidak ada galat.
  const [error, setError] = useState("");
  // Galat khusus pengajuan persetujuan, tampil di footer tepat di atas tombolnya.
  // Galat pengajuan persetujuan tampil di footer, tepat di atas tombolnya: area isi bisa tergulir dan galatnya tidak terlihat.
  const [approvalError, setApprovalError] = useState("");
  // Paket pengguna ("free" atau "pro"), dibaca dari subscriptions.ai_model_tier. Menentukan label paket dan, di server,
  // rantai model AI yang dipakai.
  const [tier, setTier] = useState<"free" | "pro">("free");
  // Sisa kuota draf bulan ini. `null` = tidak diketahui (belum dimuat atau gagal), berbeda dari 0 = habis.
  // null = belum diketahui (belum dimuat atau gagal dimuat): tidak pernah diisi angka bawaan 10 / 10.
  const [quota, setQuota] = useState<QuotaState | null>(null);
  // Pesan bila kuota gagal dimuat; dipakai untuk menampilkan tombol "Muat kuota lagi".
  const [quotaError, setQuotaError] = useState("");
  // Slug model yang menulis draf terakhir (misalnya "gemini:..."). Diformat jadi nama ramah oleh modelDisplay.
  // Model yang benar-benar menulis draf terakhir (`analysis.modelUsed`); null sebelum ada draf.
  const [modelUsed, setModelUsed] = useState<string | null>(null);
  // Hasil pemeriksaan profil (tipe ProfileCheck). Nilai awal "checking" supaya tombol terkunci sebelum jawabannya ada.
  // Profil harus punya nama, jabatan, dan skill sebelum kuota dipakai: draf dari profil kosong sia-sia.
  const [profileCheck, setProfileCheck] = useState<ProfileCheck>({ state: "checking" });
  // Hasil pencarian draf lama (tipe ExistingDraft). Nilai awal "checking".
  // A draft this user already saved for this job is shown, not made again: a new draft uses one monthly quota.
  // "checking" hides the "Buat draf" button until the lookup answers, so nobody clicks before we know.
  const [existing, setExisting] = useState<ExistingDraft>({ state: "checking" });
  // `confirmNewDraft` = true menampilkan konfirmasi "Draf baru memakai 1 kuota. Lanjutkan?" saat sudah ada draf lama.
  const [confirmNewDraft, setConfirmNewDraft] = useState(false);
  // Daftar skill yang diminta lowongan tetapi tidak ada di profil, menurut model. Hanya ada di layar, tidak disimpan di
  // database; null = belum ada draf atau pratinjau di sesi ini.
  // Skill gaps the model reported for the last draft or preview (not stored in the database).
  const [skillGaps, setSkillGaps] = useState<string[] | null>(null);
  // Daftar skill kurang yang benar-benar ditampilkan: keluaran model disaring (judul jabatan, kalimat persyaratan, dan
  // syarat pendidikan dibuang). Dihitung ulang hanya bila skillGaps atau jobTitle berubah.
  // Keluaran model disaring saat ditampilkan: judul jabatan, kalimat persyaratan, dan syarat pendidikan bukan skill (temuan 29).
  const shownSkillGaps = useMemo(() => (skillGaps === null ? null : displaySkillGaps(skillGaps, jobTitle)), [skillGaps, jobTitle]);
  // Isi draf yang sedang tampil: surat, CV hasil optimasi, dan catatan strategi AI. Tipe objek ditulis langsung di
  // `<...>` (inline type). `Record<string, any>` = objek dengan kunci teks dan nilai apa saja. Catatan: `optimizedCV`
  // disimpan di sini tetapi tidak dibaca oleh tampilan di file ini (tab CV memakai shownSkills).
  const [aiGenerated, setAiGenerated] = useState<{
    coverLetter: string;
    optimizedCV: Record<string, any>;
    aiNotes: string;
  } | null>(null);
  // Daftar skill mentah dari draf (kolom tailored_skills). `unknown` = tipe paling aman: nilainya wajib dicek dulu
  // sebelum dipakai (di sini dicek oleh highlightedSkills).
  // Isi mentah tailored_skills dari draf yang sedang tampil (kolom database atau keluaran model, belum disaring).
  // Daftar yang tampil disaring saat render, bukan saat draf dimuat: skill profil bisa baru selesai dimuat sesudah
  // draf terbuka, dan penyaringan sebelum dipotong 8 butir tidak membuang skill profil yang kebetulan di urutan akhir.
  // Jalur yang sama dengan Lamaran Saya (highlightedSkills dengan tailored_skills dan skill profil): draf yang sama
  // menampilkan daftar yang sama di kedua tempat (temuan 34). Kecocokan lowongan (match) tidak ikut menentukan isinya.
  const [rawSkills, setRawSkills] = useState<unknown>([]);
  // Skill yang ditampilkan di tab "Saran Skill CV" dan kartu "Skill disorot AI": rawSkills disaring oleh
  // highlightedSkills (tanpa duplikat, maks 8; bila skill profil sudah dimuat, hanya skill yang ada di profil yang lolos).
  const shownSkills = useMemo(
    () => highlightedSkills(rawSkills, profileSkills),
    [rawSkills, profileSkills],
  );

  // Turunan nilai (dihitung ulang tiap render; murah, jadi tanpa useMemo). planLabel = label paket ("AI paket Free");
  // modelName = nama model bila sudah ada draf, kalau belum label paket.
  // The chain of models rotates (see PLAN_MODELS), so before a draft exists the UI names the plan, not a model.
  // After a draft it names the model the Edge Function reports in analysis.modelUsed.
  const planLabel = aiPlanLabel(tier);
  const modelName = modelDisplay(modelUsed, tier);
  // Skor kecocokan (0..100) dari daftar lowongan untuk pengguna ini. `match?.score ?? null`: `?.` = baca score hanya bila
  // match bukan null; `?? null` = jadikan null bila hasilnya undefined. null ditampilkan sebagai tanda "—", bukan "0%".
  // The per-user score from the job list (profile skills against skills the posting names), never jobs.match_score,
  // which is one global number. null = no basis for a score (shown as a dash, never as 0% or a default).
  const matchScore: number | null = match?.score ?? null;
  // Tiga syarat yang menentukan boleh tidaknya membuat draf: profilOk (profil lengkap), quotaExhausted (kuota diketahui
  // dan habis; kuota null tidak dianggap habis), dan appliedInfo.applyDisabled (sudah dilamar).
  const profileOk = profileCheck.state === "ok";
  // An unknown quota does not block: the Edge Function enforces the limit and answers 429 when it is used up.
  const quotaExhausted = quota !== null && quota.remaining <= 0;
  // appliedInfo = tampilan penanda sudah dilamar (lencana, label tombol, alasan), dihitung dari data server `applied`.
  // canApply = semua syarat terpenuhi -> tombol "Buat draf" aktif.
  // Kalau diubah: menghapus `!appliedInfo.applyDisabled` membuat draf bisa dibuat untuk lowongan yang sudah dilamar.
  // STATUS UAT-023: SELESAI | unit+integrasi LOLOS (tests/appliedStatus.test.ts, tests/e2e/jobs-applied.spec.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs: Dexa Group dan Metrodata bertanda sudah dilamar, 7 kartu Dexa lain bertanda perusahaan sama, bukti vault 51) | BEKU: jangan ubah
  // Lowongan atau perusahaan yang sudah dilamar (aturan penjaga di server): draf baru tidak dibuat, jadi kuota tidak terbuang.
  const appliedInfo = appliedView(applied);
  const canApply = !quotaExhausted && profileOk && !appliedInfo.applyDisabled;
  // editable = ada draf DAN statusnya masih bisa diajukan (draft atau ready). Draf yang sudah terkirim, dijawab, atau
  // ditutup hanya ditampilkan, tidak diajukan lagi.
  // A draft that was already sent (or answered, or closed) is shown but not sent to approval again.
  const editable = application !== null && canRequestApproval(application.status);
  // Teks "sisa / batas draf" untuk layar; "belum bisa dimuat" bila kuota tidak diketahui.
  const quotaText = quota
    ? `${quota.remaining} / ${quota.quota} draf`
    : "belum bisa dimuat";

  /**
   * Memeriksa kelengkapan profil sebelum kuota boleh dipakai: draf dari profil kosong sia-sia.
   *
   * Parameter: tidak ada. Nilai kembali: Promise<void> (hasilnya masuk ke state `profileCheck`).
   *
   * Langkah kerja:
   *   1. Set state "checking" (tombol terkunci).
   *   2. Ambil pengguna yang login dari Supabase Auth; tanpa pengguna -> state "error".
   *   3. profileService.getSummary(user.id): menghitung nama, jabatan, jumlah skill / pengalaman / pendidikan.
   *   4. applyBlockers(...) memberi daftar hal wajib yang belum ada. Kosong -> "ok"; ada -> "blocked" beserta daftarnya.
   *   5. Galat apa pun -> "error" (tombol tetap terkunci).
   *
   * useCallback dengan dependensi [] = fungsi ini identitasnya tetap sepanjang hidup komponen. Itu perlu karena ia
   * masuk ke array dependensi useEffect di bawah; tanpa useCallback, efek akan berjalan ulang di setiap render.
   *
   * Kalau diubah: bila catch menyetel "ok", profil yang gagal dibaca dianggap lengkap dan kuota bisa terbuang.
   */
  const checkProfile = useCallback(async () => {
    setProfileCheck({ state: "checking" });
    try {
      // Destructuring bersarang: `const { data: { user } } = await ...` mengambil `data.user` dari objek jawaban
      // supabase.auth.getUser() (~ Auth::user()). `await` menunggu Promise selesai tanpa membekukan layar.
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setProfileCheck({ state: "error", message: "Sesi masuk berakhir. Masuk lagi untuk melanjutkan." });
        return;
      }
      // getSummary menjalankan beberapa SELECT paralel (setara: SELECT full_name, current_title FROM profiles WHERE id = ?
      // ditambah COUNT(*) pada user_skills, work_experiences, dan education per user_id). applyBlockers lalu menyaring
      // yang wajib: nama, jabatan, dan minimal satu skill. Pengalaman dan pendidikan hanya saran, tidak memblokir.
      const missing = applyBlockers(await profileService.getSummary(user.id));
      // Ternary: `kondisi ? nilaiJikaBenar : nilaiJikaSalah`.
      setProfileCheck(missing.length > 0 ? { state: "blocked", missing } : { state: "ok" });
    } catch (err) {
      // Gagal memeriksa profil = tombol tetap terkunci: lebih baik menunggu daripada membuang kuota.
      setProfileCheck({ state: "error", message: describeError(err, "Profilmu belum bisa diperiksa.") });
    }
  }, []);

  /**
   * Mencari draf yang sudah pernah dibuat pengguna untuk lowongan ini. Bila ada, draf itu ditampilkan dan TIDAK dibuat
   * ulang, karena draf baru memakai satu kuota bulanan.
   *
   * Parameter: tidak ada. Nilai kembali: Promise<void>; hasilnya masuk ke banyak state (existing, application,
   * aiGenerated, approvalId, ...).
   *
   * Langkah kerja:
   *   1. state existing = "checking".
   *   2. aiApplicationService.getDraftForJob(jobId): SELECT * FROM ai_applications WHERE user_id = ? AND job_id = ?
   *      ORDER BY created_at DESC LIMIT 1 (draf terbaru). Tidak ada -> existing = "none", selesai.
   *   3. Ada -> isi state layar dari baris itu (draftToGenerated merapikan kolom).
   *   4. Bila drafnya masih bisa diajukan, cek apakah sudah ada persetujuan pending untuk draf ini; bila ada,
   *      simpan id dan jawaban formulirnya supaya tombol langsung menjadi "Periksa sekarang".
   *
   * Kasus tepi / galat: kegagalan MENCARI draf = existing "error" (draf baru diblokir agar kuota tidak terpakai untuk
   * draf kedua). Kegagalan memeriksa persetujuan pending hanya dicatat ke console (tidak fatal).
   *
   * Dependensi [jobId]: fungsi dibuat ulang hanya bila lowongannya berganti.
   *
   * Kalau diubah: bila galat pencarian dianggap "none", tombol Buat draf muncul padahal mungkin sudah ada draf; pengguna
   * bisa memotong kuota dua kali untuk lowongan yang sama.
   */
  // Look for a draft this user already made for the job. Found: show it (and whether it already waits for approval).
  // The lookup failing is an error, not "no draft": drafting stays blocked until it answers.
  const loadExistingDraft = useCallback(async () => {
    setExisting({ state: "checking" });
    try {
      // `app` berisi baris ai_applications atau null.
      const app = await aiApplicationService.getDraftForJob(jobId);
      if (!app) {
        setExisting({ state: "none" });
        return;
      }
      // `view.tailoredSkills` ikut terisi tetapi tidak dipakai layar: daftar skill yang tampil dihitung saat render dari
      // rawSkills (diisi dari `app.tailored_skills`), supaya skill profil yang telat dimuat tetap ikut menyaring.
      // Daftar skill yang tampil dihitung saat render dari rawSkills (shownSkills), bukan dari view.tailoredSkills.
      const view = draftToGenerated(app);
      setApplication(app);
      // Draf baru menyimpan modelnya; draf lama (null) tetap memakai label paket.
      if (app.model_used) setModelUsed(app.model_used);
      setAiGenerated(view);
      setRawSkills(app.tailored_skills);
      // React menggabungkan deretan setter ini menjadi satu render ulang (batching), jadi layar tidak berkedip. Persetujuan
      // pending baru dicek sesudah draf ditandai "found" (di bawah), terpisah dari pengisian layar.
      setEditedCoverLetter(view.coverLetter);
      setExisting({ state: "found" });
      // Hanya draf yang belum terkirim (draft / ready) yang mungkin punya persetujuan pending.
      if (canRequestApproval(app.status)) {
        try {
          // Memanggil GET /api/approvals/pending lalu mencari baris untuk draf ini yang belum kedaluwarsa. Hasil null berarti
          // belum diajukan; `pending.answers` dirapikan normalizeAnswers (bentuknya jsonb apa saja).
          const pending = await getPendingApprovalFor(app.id);
          if (pending) {
            setApprovalId(pending.id);
            setPreparedAnswers(normalizeAnswers(pending.answers));
          }
        } catch (err) {
          // Kegagalan di sini tidak mematikan modal: draf tetap tampil, hanya status "sudah diajukan" yang tidak diketahui.
          // Not fatal here: "Ajukan ke Persetujuan" checks the pending list again and reports a failure itself.
          console.error("Error checking pending approval:", err);
        }
      }
    } catch (err) {
      // `console.error` hanya menulis ke konsol browser (untuk developer); pesan untuk pengguna ada di state `existing`.
      console.error("Error loading existing draft:", err);
      setExisting({ state: "error", message: describeError(err, "Draf yang sudah ada belum bisa diperiksa.") });
    }
  }, [jobId]);

  // Efek pemuat awal. Dijalankan SESUDAH render pertama dan diulang bila `jobId`, `checkProfile`, atau `loadExistingDraft`
  // berubah (praktisnya: sekali saat modal terbuka dan sekali bila lowongan berganti). Tiga pemuat dipanggil berurutan
  // tetapi masing-masing async, jadi permintaannya berjalan paralel. `loadQuota` tidak masuk array dependensi; alasan
  // pastinya tidak tercatat di kode, kemungkinan karena ia fungsi biasa (bukan useCallback) yang identitasnya berganti
  // tiap render, sehingga memasukkannya membuat efek berulang di setiap render. Fungsi itu didefinisikan di bawah efek
  // ini; itu aman karena efek baru berjalan setelah render selesai, saat `loadQuota` sudah ada.
  useEffect(() => {
    loadQuota();
    checkProfile();
    loadExistingDraft();
  }, [jobId, checkProfile, loadExistingDraft]);

  /**
   * Memuat sisa kuota draf dan paket pengguna.
   *
   * Parameter: tidak ada. Nilai kembali: Promise<void>; hasil masuk ke state quota, quotaError, dan tier.
   *
   * Langkah kerja:
   *   1. Ambil pengguna yang login; tanpa pengguna -> berhenti diam-diam.
   *   2. Dua permintaan paralel (Promise.all): RPC get_quota_status (kuota bulan ini) dan baca paket dari tabel
   *      subscriptions.
   *   3. RPC gagal -> kuota null + pesan galat (JANGAN tampil seperti kuota penuh). Berhasil -> parse jadi { quota, used,
   *      remaining }.
   *   4. Paket dibaca terpisah: gagal baca paket tidak membatalkan kuota; paket tetap "free" bila bukan "pro".
   *
   * Kalau diubah: bila `setQuota(null)` pada galat diganti angka bawaan (mis. 10), layar akan memalsukan kuota. Server
   * tetap penegak sebenarnya (Edge Function menolak bila habis).
   */
  const loadQuota = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      // Promise.all menunggu semua Promise di dalam array selesai dan mengembalikan hasilnya dalam urutan yang sama; kedua
      // query berjalan bersamaan, bukan berurutan. Destructuring array `[statusRes, subRes]` memberi nama pada kedua hasil.
      // - get_quota_status: fungsi Postgres (SECURITY DEFINER) yang menjawab JSON { used, quota, remaining, tier, period }
      //   dari tabel subscriptions (lihat database/rpc.sql dan migrasi sesudahnya). Setara `SELECT get_quota_status(?)`.
      // - subscriptions: setara `SELECT ai_model_tier FROM subscriptions WHERE user_id = ? LIMIT 1`; `.maybeSingle()` = boleh
      //   nol baris (hasil null), galat bila ada lebih dari satu. Eloquent: Subscription::where('user_id', $id)->first().
      // Quota comes from the database function the Edge Function also uses (it counts this month's drafts);
      // the plan tier comes from subscriptions. The old code read columns that do not exist in schema.sql.
      const [statusRes, subRes] = await Promise.all([
        supabase.rpc("get_quota_status", { p_user_id: user.id }),
        supabase.from("subscriptions").select("ai_model_tier").eq("user_id", user.id).maybeSingle(),
      ]);
      // Supabase tidak melempar exception untuk galat query; ia mengembalikan objek { data, error }, jadi `error` harus
      // dicek manual (beda dengan Eloquent yang melempar exception).
      if (statusRes.error) {
        // A failed RPC must not look like a full quota: keep it unknown and say so.
        console.error("Error loading quota:", statusRes.error);
        setQuota(null);
        setQuotaError(describeError(statusRes.error, "Sisa kuota belum bisa dimuat."));
      } else {
        // Mengurai JSON jawaban RPC (menormalkan angka dan nama kolom) menjadi { quota, used, remaining }.
        const q = parseQuotaStatus(statusRes.data);
        setQuota({ quota: q.quota, used: q.used, remaining: q.remaining });
        setQuotaError("");
      }
      // `subRes.data?.ai_model_tier === "pro" ? "pro" : "free"`: `?.` mencegah galat bila data null; nilai selain "pro"
      // (termasuk null) menjadi "free".
      if (!subRes.error) setTier(subRes.data?.ai_model_tier === "pro" ? "pro" : "free");
    } catch (err) {
      console.error("Error loading quota:", err);
      setQuota(null);
      setQuotaError(describeError(err, "Sisa kuota belum bisa dimuat."));
    }
  };

  // Efek penghitung detik untuk teks kemajuan. Berjalan setiap kali `generating` berubah.
  //   - generating false: reset ke 0 dan berhenti (tidak ada timer). `return;` tanpa nilai = tanpa pembersih.
  //   - generating true: catat waktu mulai, lalu setInterval menghitung ulang detik berjalan tiap 1000 ms.
  // Fungsi yang dikembalikan (`() => clearInterval(timer)`) adalah cleanup: dijalankan React sebelum efek berikutnya dan
  // saat modal ditutup, sehingga timer tidak menggantung dan tidak memperbarui komponen yang sudah hilang.
  // Kalau diubah: bila cleanup dihapus, timer lama terus berjalan setiap kali draf dibuat ulang.
  // Penghitung detik hanya berjalan selama draf dibuat; dibersihkan saat selesai, gagal, atau jendela ditutup.
  useEffect(() => {
    if (!generating) {
      setGeneratingElapsed(0);
      return;
    }
    // Date.now() = milidetik sejak 1 Januari 1970 (epoch). Detik berjalan = selisih sekarang dan startedAt dibagi 1000,
    // dibulatkan ke bawah (Math.floor). Dihitung dari jam, bukan dengan menambah 1 tiap tick, agar akurat walau tab
    // browser sempat melambat.
    const startedAt = Date.now();
    setGeneratingElapsed(0);
    const timer = setInterval(() => setGeneratingElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [generating]);

  /**
   * Membuat draf lamaran baru dengan AI. INI satu-satunya aksi di modal yang memotong kuota bulanan.
   *
   * Parameter: tidak ada. Nilai kembali: Promise<void>; hasil masuk ke state.
   *
   * Langkah kerja:
   *   1. Dua penjaga: profil harus lengkap, dan tidak boleh ada permintaan generate yang sedang jalan (klik ganda).
   *   2. aiApplicationService.createDraftWithAnalysis({ jobId, tone: "professional" }) memanggil Edge Function
   *      `generate-application` mode "generate": server memeriksa kuota, menulis surat dengan model AI, menyimpan baris
   *      ai_applications, dan memotong kuota.
   *   3. Salin hasil ke state layar (draf, skill kurang, model, surat, skill mentah) dan kosongkan sisa state persetujuan.
   *   4. Beri tahu induk lewat onDraftCreated agar lencana kuota di halaman Lowongan memuat ulang.
   *   5. Kuota diperbarui dari jawaban Edge Function, atau dibaca ulang dari database bila jawaban tidak memuatnya.
   *
   * Kasus tepi / galat: bila server mengembalikan lamaran aktif yang sudah ada (`reused` true: permintaan ganda atau
   * jendela lama), ditampilkan toast dan kuota tidak terpakai. Galat apa pun masuk ke state `error` dalam kalimat ramah.
   * `finally` selalu membuka kembali penjaga dan mematikan spinner.
   *
   * Kalau diubah: menghapus `inFlight` membuat dua klik cepat mengirim dua permintaan. Menghapus `if (!profileOk) return`
   * membuka celah memakai kuota dengan profil kosong bila tombol entah bagaimana terpencet.
   */
  // Generate the application draft (server-side AI; consumes 1 monthly quota)
  const generate = async () => {
    // Penjaga pertama. Tombolnya sendiri sudah mati lewat `canApply`; ini jaring pengaman bila fungsi terpanggil dengan jalur
    // lain.
    if (!profileOk) return; // penjaga kedua: tombol sudah terkunci, tetapi kuota tidak boleh terpakai karena celah
    // Penjaga kedua: tolak bila generate lain masih berjalan. Pola `return` lebih awal (early return) memotong fungsi di sini.
    if (inFlight.current.generate) return; // klik ganda: satu permintaan saja, kuota tidak terpotong dua kali
    // Nyalakan penjaga SEBELUM pemanggilan asinkron pertama (kata kunci yang menunggu), supaya klik kedua yang datang beberapa milidetik kemudian sudah terblokir.
    inFlight.current.generate = true;
    try {
      setGenerating(true);
      setError("");
      // Destructuring dengan ganti nama: `application: app` mengambil properti `application` tetapi menamainya `app` di sini.
      // Jawabannya: `application` (baris draf yang tersimpan), `analysis` (skillGaps, warnings, modelUsed, quota; hanya
      // untuk layar), dan `reused` (true bila server memakai lamaran aktif yang sudah ada).
      const { application: app, analysis, reused } = await aiApplicationService.createDraftWithAnalysis({ jobId, tone: "professional" });
      setApplication(app);
      setSkillGaps(analysis.skillGaps);
      setModelUsed(analysis.modelUsed);
      // `as Record<string, any>` = type assertion (memberi tahu TypeScript bentuknya; tidak ada efek saat jalan). `|| {}` =
      // pakai objek kosong bila nilainya null / undefined.
      setAiGenerated({
        coverLetter: app.cover_letter,
        optimizedCV: (app.optimized_cv as Record<string, any>) || {},
        aiNotes: app.ai_notes,
      });
      setRawSkills(app.tailored_skills);
      setEditedCoverLetter(app.cover_letter);
      // A new draft replaces whatever was on screen (an earlier draft stays saved in Lamaran Saya).
      setExisting({ state: "none" });
      setConfirmNewDraft(false);
      setApprovalId(null);
      setPreparedAnswers([]);
      setApprovalError("");
      setIsEditing(false);
      // `fn?.()` = panggil fungsi hanya bila ada (prop ini opsional). Dipanggil juga saat `reused` true; tidak berbahaya karena
      // induk hanya memuat ulang kuota dan penanda.
      // Draf terbuat berarti kuota terpakai: lencana kuota di halaman Lowongan (di belakang jendela ini) harus
      // dibaca ulang, kalau tidak ia tetap menulis angka lama (temuan 32, uji klik 21 November 2026).
      onDraftCreated?.();
      // Kuota tidak terpakai pada kasus ini, jadi pengguna diberi tahu mengapa yang tampil bukan draf baru.
      // Lamaran aktif yang sudah ada dikembalikan server (permintaan ganda): bukan draf baru, kuota tidak terpakai.
      if (reused) toast.info(REUSED_DRAFT_NOTICE);
      // analysis.quota = kuota SESUDAH draf ini menurut Edge Function; dipakai agar angka di layar langsung benar tanpa
      // permintaan tambahan.
      // The Edge Function reports the quota after this draft; use it so the screen is right at once.
      // Without it (older response), ask the database again.
      if (analysis.quota) {
        setQuota({ quota: analysis.quota.quota, used: analysis.quota.used, remaining: analysis.quota.remaining });
        setQuotaError("");
      } else {
        await loadQuota();
      }
    } catch (err: any) {
      // `catch (err: any)` memberi tipe any pada galat (secara bawaan unknown) agar bisa dibaca bebas. describeError mengubah
      // galat (kuota habis, jaringan, AI sibuk, batas waktu browser) menjadi kalimat yang jelas untuk pengguna.
      // Blok `finally` di bawah jalan baik sukses maupun gagal: penjaga dibuka kembali dan spinner dimatikan supaya tombol tidak macet.
      setError(describeError(err, "Draf belum bisa dibuat. Coba lagi."));
    } finally {
      inFlight.current.generate = false;
      setGenerating(false);
    }
  };

  /**
   * Menulis ulang surat lamaran tanpa memotong kuota (Edge Function mode "analyze" = pratinjau). Hasilnya LANGSUNG
   * disimpan sebagai surat draf ini.
   *
   * Parameter: tidak ada. Nilai kembali: Promise<void>.
   *
   * Langkah kerja:
   *   1. Butuh draf yang sudah ada; nyalakan `regenerating`, tutup kotak konfirmasi, bersihkan galat.
   *   2. aiApplicationService.getJobInsights(jobId) memanggil Edge Function mode "analyze" dan mengembalikan surat, CV,
   *      skill, catatan strategi, dan skill kurang.
   *   3. Perbarui state layar dengan hasil itu.
   *   4. Simpan surat baru ke ai_applications (UPDATE cover_letter), lalu sinkronkan ke persetujuan pending bila ada.
   *   5. Toast sesuai hasil sinkron: "synced" sukses, "failed" peringatan, "skipped" diam.
   *
   * Kasus tepi / galat: yang disimpan ke database hanya surat; skill dan catatan strategi baru hanya tampil di layar. Kode
   * tidak memeriksa apakah surat hasil tulis ulang kosong sebelum menyimpannya.
   *
   * Kalau diubah: bila getJobInsights diganti pemanggilan mode "generate", tombol "gratis" ini jadi memotong kuota.
   */
  // Free preview-style regeneration (mode "analyze" — does NOT consume quota)
  const performRegenerate = async () => {
    if (!application) return;
    try {
      setRegenerating(true);
      setConfirmRewrite(false);
      setError("");
      // Hasil mode "analyze" tidak disimpan oleh server; karena itu langkah penyimpanan dilakukan sendiri di bawah.
      const insights = await aiApplicationService.getJobInsights(jobId);
      setSkillGaps(insights.skillGaps);
      if (insights.modelUsed) setModelUsed(insights.modelUsed);
      setEditedCoverLetter(insights.coverLetter);
      setAiGenerated({
        coverLetter: insights.coverLetter,
        optimizedCV: insights.optimizedCV as Record<string, any>,
        aiNotes: insights.aiNotes,
      });
      setRawSkills(insights.tailoredSkills);
      // Setara `UPDATE ai_applications SET cover_letter = ?, updated_at = now() WHERE id = ?` (Eloquent:
      // AIApplication::find($id)->update([...])).
      await aiApplicationService.updateCoverLetter(application.id, insights.coverLetter);
      // performRegenerate: bila draf sudah di antrean persetujuan (approvalId ada), surat di sana juga diganti lewat PATCH ke backend. Hasilnya
      // tidak melempar galat: "synced" / "skipped" / "failed", agar kegagalan sinkron tidak membuat penyimpanan draf tampak gagal.
      const synced = await syncPendingApprovalCoverLetter(approvalId, insights.coverLetter);
      // Spread `{ ...application, cover_letter: x }` = salin semua properti application lalu timpa cover_letter dengan nilai
      // baru; objek lama tidak diubah (state React harus diganti dengan objek baru, bukan dimodifikasi di tempat).
      setApplication({ ...application, cover_letter: insights.coverLetter });
      setIsEditing(false);
      // Dua baris ini satu rantai if / else if: sukses -> toast hijau, gagal -> toast peringatan; "skipped" tidak menampilkan apa pun.
      if (synced === "synced") toast.success("Surat baru ikut diperbarui di antrean Persetujuan.");
      else if (synced === "failed") toast.warning(APPROVAL_COVER_SYNC_FAILED);
    } catch (err: any) {
      setError(describeError(err, "Surat belum bisa ditulis ulang. Coba lagi."));
    } finally {
      setRegenerating(false);
    }
  };

  /**
   * Tombol "Tulis ulang (gratis)". Bila isi surat di layar BERBEDA dari yang tersimpan (ada editan manual yang belum
   * disimpan), minta konfirmasi dulu supaya editan tidak hilang tanpa sadar; kalau tidak, langsung jalankan
   * performRegenerate. `void` di depan pemanggilan = sengaja mengabaikan Promise-nya (tidak ditunggu).
   * Kalau diubah: bila pembandingan dihapus, editan manual bisa tertimpa tanpa peringatan.
   */
  const regenerate = () => {
    if (!application) return;
    // `?? ""` = jadikan string kosong bila cover_letter null / undefined, supaya pembandingan tidak salah.
    if (editedCoverLetter !== (application.cover_letter ?? "")) {
      setConfirmRewrite(true);
      return;
    }
    void performRegenerate();
  };

  /**
   * Menyimpan surat yang disunting pengguna: UPDATE ke ai_applications, lalu menyamakan surat di antrean persetujuan
   * (bila draf sudah diajukan), lalu menutup mode sunting. Galat ditampilkan di state `error`.
   * Kalau diubah: tanpa syncPendingApprovalCoverLetter, surat di draf dan surat di antrean persetujuan bisa berbeda; yang
   * dibaca agen nanti adalah surat di antrean.
   */
  const handleSaveEdit = async () => {
    if (!application) return;
    try {
      setError("");
      await aiApplicationService.updateCoverLetter(application.id, editedCoverLetter);
      const synced = await syncPendingApprovalCoverLetter(approvalId, editedCoverLetter);
      setApplication({ ...application, cover_letter: editedCoverLetter });
      setIsEditing(false);
      if (synced === "synced") toast.success("Perubahan surat ikut diperbarui di antrean Persetujuan.");
      else if (synced === "failed") toast.warning(APPROVAL_COVER_SYNC_FAILED);
    } catch (err: any) {
      setError(describeError(err, "Perubahan belum tersimpan. Coba lagi."));
    }
  };

  /**
   * Membatalkan sunting: isi kolom dikembalikan ke surat tersimpan; bila tidak ada, ke surat hasil AI; bila tidak ada
   * juga, string kosong (rantai `a ?? b ?? c` mengambil nilai pertama yang bukan null / undefined). Tidak memanggil server: hanya state yang berubah.
   * Kalau diubah: bila `setIsEditing(false)` dihapus, kolom sunting tetap terbuka walau isinya sudah dikembalikan.
   */
  const handleCancelEdit = () => {
    setEditedCoverLetter(application?.cover_letter ?? aiGenerated?.coverLetter ?? "");
    setIsEditing(false);
  };

  /**
   * Dipanggil tepat sebelum pengajuan: bila ada editan yang belum disimpan, simpan dulu ke database dan antrean, supaya
   * yang diajukan adalah surat yang terlihat di layar. Tidak melakukan apa pun bila surat tidak berubah atau kosong.
   * Catatan: hasil sinkron ke antrean di sini tidak dicek (tidak ada toast peringatan seperti di handleSaveEdit);
   * requestApprovalForDraft menyelaraskan surat sekali lagi saat mengajukan.
   * Kalau diubah: bila fungsi ini tidak dipanggil di handleRequestApproval, surat yang diajukan tetap editedCoverLetter,
   * tetapi baris draf di ai_applications masih berisi surat lama, sehingga isi draf dan isi persetujuan berbeda.
   */
  const persistPendingEdit = async () => {
    // Tiga syarat sekaligus: ada draf, surat di layar tidak kosong, dan berbeda dari surat tersimpan.
    if (application && editedCoverLetter && editedCoverLetter !== application.cover_letter) {
      await aiApplicationService.updateCoverLetter(application.id, editedCoverLetter);
      await syncPendingApprovalCoverLetter(approvalId, editedCoverLetter);
      setApplication({ ...application, cover_letter: editedCoverLetter });
    }
  };

  /**
   * Gerbang human-in-the-loop: draf yang sudah ditinjau diajukan ke antrean persetujuan. Ini BUKAN pengiriman lamaran.
   * Hanya persetujuan pengguna di halaman /approvals (POST /api/approvals/:id/approve) yang membuat agen boleh mengirim.
   *
   * Parameter: tidak ada. Nilai kembali: Promise<void>.
   *
   * Langkah kerja:
   *   1. Perlu draf; tolak klik ganda lewat inFlight.request.
   *   2. persistPendingEdit(): simpan editan surat yang tertinggal.
   *   3. requestApprovalForDraft(...): cek dulu apakah sudah ada persetujuan pending untuk draf ini. Ada -> kembalikan
   *      itu (created = false). Tidak ada -> POST /api/approvals (created = true).
   *   4. Simpan id persetujuan dan jawaban formulir yang disiapkan backend; hitung berapa yang perlu dicek.
   *   5. Toast: sudah ada di antrean / masuk antrean dengan N jawaban perlu dicek / masuk antrean biasa.
   *   6. onSuccess() agar induk memuat ulang daftar dan kuota.
   *
   * Kasus tepi / galat: galat ditampilkan di footer (approvalError) dan toast, ditambah kalimat bahwa draf tetap tersimpan.
   * Kalau diubah: menghapus pengecekan "pending" di requestApprovalForDraft berisiko membuat dua persetujuan untuk draf
   * yang sama. Komentar di lib/draftApproval.ts menyebut POST /api/approvals tidak menolak duplikat per draf, jadi klien
   * memeriksa daftar pending dulu; komentar di approvalService menyebut POST-nya idempoten per (user_id, job_id).
   * Keduanya ditangani dengan memeriksa dulu.
   */
  // Human-in-the-loop gate: the reviewed draft goes to the approval queue. Only an approval
  // (Approvals page -> POST /api/approvals/:id/approve) lets the agent submit it.
  const handleRequestApproval = async () => {
    if (!application) return;
    // Penjaga klik ganda untuk pengajuan.
    if (inFlight.current.request) return; // klik ganda: satu persetujuan saja
    inFlight.current.request = true;
    try {
      setRequesting(true);
      setError("");
      setApprovalError("");
      // Surat yang diajukan = surat yang dilihat pengguna di layar.
      await persistPendingEdit();
      // Objek argumen berisi data yang dibutuhkan backend untuk membuat baris persetujuan. `created` = apakah baris baru
      // dibuat (false bila yang dikembalikan persetujuan lama).
      // Same call as the "Ajukan ke Persetujuan" button on Lamaran Saya. A draft that already waits for approval
      // is not queued twice: that approval comes back with created = false.
      const { approval, created } = await requestApprovalForDraft({
        applicationId: application.id,
        jobId,
        jobTitle,
        company,
        // Sumber lowongan (mis. "dealls", "greenhouse"); null bila tidak diketahui.
        platform: jobData?.platform_source ?? null,
        // `||` memakai surat di layar; bila kosong, jatuh ke surat tersimpan.
        coverLetter: editedCoverLetter || application.cover_letter,
      });
      // Bila server tidak mengembalikan id, dipakai teks "pending" agar layar tetap tahu bahwa draf sudah diajukan.
      // syncPendingApprovalCoverLetter menganggap "pending" sebagai tanpa id dan tidak mengirim sinkron.
      setApprovalId(approval?.id ?? "pending");
      // `answers` dari backend (jsonb) bisa berupa array, string JSON, atau null; normalizeAnswers merapikannya.
      const answers = normalizeAnswers(approval?.answers);
      setPreparedAnswers(answers);
      // Jumlah jawaban yang keyakinannya tidak tinggi atau perlu ditinjau; ditampilkan di toast.
      const check = countNeedingAttention(answers);
      // Rantai ternary: (1) bukan baru -> "sudah ada di antrean"; (2) baru dan ada jawaban perlu dicek -> sebut jumlahnya;
      // (3) selain itu -> kalimat biasa.
      toast.success(
        !created
          ? "Draf ini sudah ada di antrean persetujuan. Setujui di halaman Persetujuan."
          : check > 0
            ? `Draf masuk antrean persetujuan. ${check} jawaban formulir perlu kamu cek di halaman Persetujuan.`
            : "Draf masuk antrean persetujuan. Setujui di halaman Persetujuan."
      );
      onSuccess();
    } catch (err: any) {
      // Pesan galat ditulis sekali lalu dipakai dua tempat (footer dan toast), supaya tidak hilang bila pengguna menggulir.
      const message = `${describeApprovalError(err, "Draf belum bisa diajukan.")} Draf tetap tersimpan di menu Lamaran.`;
      setApprovalError(message);
      toast.error(message);
    } finally {
      // Buka kembali penjaga pengajuan.
      inFlight.current.request = false;
      setRequesting(false);
    }
  };

  /**
   * Tombol kecil "Isi Formulir Saja". Mengantre tugas agar worker membuka formulir lowongan di server dan mengisinya,
   * lalu BERHENTI sebelum tombol kirim (tanpa persetujuan, hanya untuk melihat hasil isian). Modal ditutup sesudahnya;
   * statusnya dipantau di menu Lamaran, bagian Antrean Agen.
   *
   * Langkah kerja: tolak klik ganda; automationQueue.enqueueAutoApply(jobId) -> POST /api/queue/apply di backend; toast
   * sukses; onSuccess() dan onClose(). Galat masuk ke state `error`.
   * Kalau diubah: tombol ini hanya ditampilkan bila lowongan punya external_url, bukan manualOnly, dan bukan kasus
   * ekstensi (lihat footer); mengubah syarat itu bisa menawarkan fitur yang tidak jalan untuk portal berlogin.
   */
  // Fill-only run: the worker fills the external form and stops before Submit (no approval yet).
  const handleAutoApply = async () => {
    // Penjaga klik ganda untuk antrean formulir.
    if (inFlight.current.enqueue) return; // klik ganda: satu tugas antrean saja
    inFlight.current.enqueue = true;
    try {
      setEnqueuing(true);
      setError("");
      // Backend memasukkan satu baris ke tabel antrean agen (automation_queue) berstatus pending; worker mengambilnya
      // (polling) dan mengerjakannya.
      await automationQueue.enqueueAutoApply(jobId);
      toast.success("Tugas masuk antrean. Agen akan mengisi formulir tanpa menekan kirim. Pantau di menu Lamaran, bagian Antrean Agen.");
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(describeError(err, "Tugas belum bisa dimasukkan ke antrean. Coba lagi."));
    } finally {
      inFlight.current.enqueue = false;
      setEnqueuing(false);
    }
  };

  // Definisi tab. `as const` membuat array menjadi tuple baca-saja dengan nilai literal: `key` bertipe tepat "cover" |
  // "cv" | "strategy", cocok dengan tipe state activeTab. `icon` menyimpan KOMPONEN ikon (bukan elemen); di JSX dirender
  // sebagai `<tab.icon />`. Tabnya sendiri digambar dengan tabs.map(...) di tampilan, mirip @foreach di Blade.
  const tabs = [
    { key: "cover", label: "Surat Lamaran", icon: FileText },
    { key: "cv", label: "Saran Skill CV", icon: Eye },
    { key: "strategy", label: "Strategi AI", icon: Zap },
  ] as const;

  // ATURAN TAMPIL YANG SERING DITANYA (kondisi di JSX di bawah)
  // - Tombol "Buat draf dengan AI": aktif hanya bila `canApply`. Labelnya berganti menurut prioritas: sudah dilamar
  //   (appliedInfo.applyLabel), lalu kuota habis, lalu profil belum lengkap, lalu teks normal "(pakai 1 kuota)".
  // - Banner "Kamu sudah punya draf": tampil bila existing.state === "found". Tombol "Buat draf baru" hanya muncul bila
  //   canApply dan canStartNewDraft(status) (status lamaran lama "closed"). Klik pertama membuka konfirmasi
  //   (confirmNewDraft); klik tombol konfirmasinya memanggil generate. Bila lamaran lama masih aktif, yang tampil hanya
  //   teks ACTIVE_APPLICATION_HINT.
  // - HitlTrack (garis lintasan) selalu menunjuk tahap "gate" (Persetujuanmu); yang berubah hanya teks caption: draf tidak
  //   bisa diajukan lagi (status sudah terkirim dan seterusnya), draf menunggu persetujuan (berlaku APPROVAL_VALID_TEXT),
  //   atau draf siap diajukan.
  // - Kotak "Jalur lamaran": kuning bila channelInfo.manualOnly, biru selain itu. Bila needsExtension, tampil tombol
  //   "Sambungkan ekstensi" (tautan ke /settings dengan hash "ekstensi"). Untuk ATS rawan CAPTCHA (bukan portal login) dan
  //   external_url yang aman (safeExternalHref), ada juga tautan "Buka lowongan di situsnya" sebagai jalan tanpa ekstensi.
  // - Jawaban formulir siapan agen: hanya bila approvalId ada DAN preparedAnswers tidak kosong. Baris yang needsAttention
  //   berwarna oranye; keyakinannya ditulis persen dan tingkat (Tinggi / Sedang / Rendah).
  // - Empat kartu skor: "Skill disorot AI" = shownSkills.length; "Skor Kecocokan" = matchScore (tanda "—" bila null) plus
  //   matchCaption; kartu paket = modelName dan tier; kartu "Siap" hanya teks tetap.
  // - Tab dirender dengan `activeTab === "..." && ...`: hanya isi tab aktif yang ada di DOM. role dan aria-* mengikuti pola
  //   WAI-ARIA tabs (aksesibilitas pembaca layar).
  //     * Surat: tombol Sunting / Batal (membalik isEditing), "Tulis ulang (gratis)" (regenerate), kotak konfirmasi
  //       confirmRewrite, lalu textarea (saat isEditing) atau teks surat `editedCoverLetter || application.cover_letter`.
  //     * Saran Skill CV: hanya daftar shownSkills. Ini saran kata kunci untuk CV, bukan berkas PDF baru.
  //     * Strategi AI: nama model, catatan aiNotes (teks apa adanya di <pre>), dan kotak "skill kurang" bila
  //       shownSkillGaps tidak null.
  // - Footer: bila approvalId ada -> tautan "Periksa sekarang" ke /approvals dengan parameter periksa=<id>. Bila belum dan
  //   `editable` -> tombol ajukan. Labelnya: "Mengajukan..." (requesting), "Coba ajukan lagi" (ada approvalError),
  //   "Ajukan lagi ke Persetujuan" (status "ready"), atau "Ajukan ke Persetujuan". Tombol kecil "Isi Formulir Saja" hanya bila
  //   jobData.external_url ada, bukan manualOnly, dan bukan needsExtension.
  //
  // CONTOH PERUBAHAN CEPAT (untuk live coding)
  // - Ganti nada surat: ubah "professional" di generate().
  // - Ganti jumlah skill yang disorot: argumen `max` (bawaan 8) pada highlightedSkills di src/lib/matchScore.ts.
  // - Ganti teks tombol utama: cari "Buat draf dengan AI (pakai 1 kuota)" di cabang layar awal.
  // - Sembunyikan "Isi Formulir Saja": ubah syarat `jobData?.external_url && ...` di footer.
  // - Bila `canApply` dipaksa true saat profil kosong: tombol aktif, tetapi generate() tetap berhenti di penjaga
  //   `if (!profileOk) return`. Bila kuota sebenarnya habis, yang menolak adalah Edge Function di server.
  // PETA TAMPILAN (JSX di bawah). JSX = tulisan mirip HTML di dalam JavaScript. Penanda yang dipakai:
  // - `{ ... }` menyisipkan ekspresi JavaScript (~ {{ }} di Blade). `className` = atribut class HTML. `htmlFor` = for.
  // - `kondisi && <X />` = tampilkan X hanya bila kondisi benar (~ @if). `a ? <A /> : <B />` = pilih salah satu.
  // - `daftar.map((item) => <li key={...}>...</li>)` = ulang per elemen (~ @foreach). `key` wajib unik: React memakainya
  //   untuk mencocokkan elemen antar render.
  // - `<>...</>` = Fragment, pembungkus tanpa elemen HTML. `onClick={fn}` memasang pengendali klik.
  // - Kelas seperti `min-h-11`, `rounded-xl`, `text-sm` adalah utilitas Tailwind CSS (gaya). `aria-*` dan `role` = aksesibilitas
  //   untuk pembaca layar; `data-testid` = penanda untuk tes otomatis.
  //
  // Struktur:
  //   Dialog (open selalu true selama komponen ada; onOpenChange(false) dari Esc / klik di luar / tombol X memanggil onClose)
  //    +- DialogHeader: ikon bot, judul "Lamar dengan AI", "{company} · {jobTitle}", lencana nama model
  //    +- Banner kuota habis (hanya bila `quota` diketahui dan `quotaExhausted`)
  //    +- Area isi yang bisa digulir. Hanya SATU dari enam cabang tampil, dicek berurutan:
  //    |     1. generating                -> spinner, "{planLabel} sedang menulis lamaranmu...", hitung detik
  //    |     2. error && !application     -> kotak galat + tombol "Coba lagi" (generate)
  //    |     3. existing "checking"       -> "Memeriksa draf yang sudah ada..."
  //    |     4. existing "error"          -> galat + "Coba lagi" (loadExistingDraft); draf baru diblokir
  //    |     5. !application || !aiGenerated -> layar awal: penanda sudah dilamar, status profil, sisa kuota, tombol "Buat draf"
  //    |     6. selain itu (draf ada)     -> banner "sudah punya draf", HitlTrack, kotak jalur lamaran, galat, jawaban formulir
  //    |                                     siapan agen, info model dan kuota, empat kartu skor, tab Surat / Saran Skill CV /
  //    |                                     Strategi AI
  //    +- Footer: galat, galat pengajuan, tombol Tutup, tombol Ajukan ke Persetujuan (atau tautan "Periksa sekarang" bila
  //       sudah diajukan), teks bantu dan tombol kecil "Isi Formulir Saja"
  // Kalau diubah: urutan cabang menentukan prioritas, mis. `generating` harus di atas supaya spinner menang saat membuat draf.
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="flex w-full max-w-3xl max-h-[90vh] flex-col gap-0 overflow-hidden p-0">
        {/* Header */}
        <DialogHeader className="border-b border-[#E0E0E0] p-5 pr-14">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-left">
              <div className="h-10 w-10 shrink-0 rounded-xl bg-[#0A5BE0]/10 grid place-items-center" aria-hidden="true">
                <Bot className="h-5 w-5 text-[#0A5BE0]" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="text-lg font-bold">Lamar dengan AI</DialogTitle>
                <DialogDescription className="truncate">{company} · {jobTitle}</DialogDescription>
              </div>
            </div>
            <span className="hidden shrink-0 items-center gap-1 rounded-full bg-[#F5F5F5] px-2.5 py-1 text-xs font-semibold text-muted-foreground sm:inline-flex">
              <Sparkles className="h-3 w-3" aria-hidden="true" /> {modelName}
            </span>
          </div>
        </DialogHeader>

        {/* Kuota habis: jelaskan kapan pulih dan apa yang masih bisa dilakukan */}
        {quota && quotaExhausted && (
          <div role="alert" className="mx-5 mt-4 rounded-xl border border-[#FDE68A] bg-[#FEF3C7] p-3">
            <p className="flex items-start gap-2 text-sm text-[#92400E]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Kuota draf bulan ini sudah habis ({quota.used} dari {quota.quota} terpakai). Kuota dihitung per bulan dan akan
                direset bulan depan. Sementara itu kamu masih bisa melihat lowongan dan memeriksa lamaran yang sudah ada.
              </span>
            </p>
            <div className="mt-2 flex flex-wrap gap-2 pl-6">
              <Link to="/applications" onClick={onClose} className="inline-flex min-h-11 items-center rounded-lg border-2 border-[#92400E]/40 px-4 text-sm font-semibold text-[#92400E] hover:bg-[#92400E]/10">Lihat lamaranku</Link>
              <Link to="/approvals" onClick={onClose} className="inline-flex min-h-11 items-center rounded-lg border-2 border-[#92400E]/40 px-4 text-sm font-semibold text-[#92400E] hover:bg-[#92400E]/10">Buka Persetujuan</Link>
            </div>
          </div>
        )}

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5">
          {generating ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              {/* Hanya teks tetap ini yang dibacakan pembaca layar; penghitung detik di bawahnya diam. */}
              <div role="status" aria-live="polite" className="flex flex-col items-center">
                <Loader2 className="h-8 w-8 animate-spin text-[#0A5BE0] mb-3" aria-hidden="true" />
                <p className="text-sm text-muted-foreground">
                  {planLabel} sedang menulis lamaranmu...
                </p>
              </div>
              <p data-testid="draft-progress" className="mt-3 text-sm font-semibold tabular-nums text-[#16150F]">
                {draftProgressText(generatingElapsed)}
              </p>
              {draftWaitHint(generatingElapsed) && (
                <p data-testid="draft-wait-hint" className="mt-1 max-w-sm text-xs text-muted-foreground">
                  {draftWaitHint(generatingElapsed)}
                </p>
              )}
            </div>
          ) : error && !application ? (
            <div className="space-y-3">
              <div role="alert" className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-700">{error}</div>
              <button
                type="button"
                onClick={generate}
                disabled={!canApply}
                className="min-h-11 px-4 rounded-lg bg-[#0A5BE0] text-white text-sm font-semibold disabled:opacity-60"
              >
                Coba lagi
              </button>
            </div>
          ) : existing.state === "checking" ? (
            <div className="flex flex-col items-center justify-center py-12" role="status" aria-live="polite">
              <Loader2 className="h-8 w-8 animate-spin text-[#0A5BE0] mb-3" aria-hidden="true" />
              <p className="text-sm text-muted-foreground">Memeriksa draf yang sudah ada untuk lowongan ini...</p>
            </div>
          ) : existing.state === "error" ? (
            <div className="space-y-3">
              <div role="alert" className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-700">
                {existing.message} Draf baru belum dibuat, supaya kuota tidak terpakai untuk draf kedua.
              </div>
              <button type="button" onClick={loadExistingDraft} className="min-h-11 px-4 rounded-lg bg-[#0A5BE0] text-white text-sm font-semibold">
                Coba lagi
              </button>
            </div>
          ) : !application || !aiGenerated ? (
            /* Layar sebelum draf dibuat */
            <div className="flex flex-col items-center justify-center py-10 text-center gap-4">
              <div className="h-14 w-14 rounded-2xl bg-[#0A5BE0]/10 grid place-items-center" aria-hidden="true">
                <Sparkles className="h-7 w-7 text-[#0A5BE0]" />
              </div>
              <div className="max-w-md">
                <h3 className="font-bold text-lg">Buat draf lamaran dengan AI</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  {planLabel} akan menulis surat lamaran yang dioptimalkan untuk sistem seleksi (ATS)
                  dan menganalisis kecocokanmu untuk <b>{jobTitle}</b> di <b>{company}</b>.
                </p>
              </div>

              {/* Lowongan atau perusahaan yang sudah dilamar: ditampilkan sebelum tombol yang memakai kuota */}
              {(appliedInfo.badges.length > 0 || appliedInfo.warning) && (
                <div className="w-full max-w-md text-left">
                  <AppliedMarkers view={appliedInfo} onNavigate={onClose} />
                  {appliedInfo.applyReason && (
                    <p role="alert" data-testid="apply-disabled-reason" className="mt-2 text-sm text-amber-900">{appliedInfo.applyReason}</p>
                  )}
                </div>
              )}

              {/* Profil harus lengkap dulu: kuota tidak dipakai untuk profil kosong */}
              {profileCheck.state === "checking" && (
                <p role="status" className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Memeriksa profilmu...
                </p>
              )}
              {profileCheck.state === "blocked" && (
                <div role="alert" className="w-full max-w-md rounded-xl border-2 border-amber-300 bg-amber-50 p-4 text-left">
                  <p className="flex items-center gap-2 text-sm font-semibold text-amber-900">
                    <UserCog className="h-4 w-4" aria-hidden="true" /> Lengkapi profil dulu
                  </p>
                  <p className="mt-1 text-sm text-amber-900">
                    AI memakai profilmu untuk menulis lamaran. Dengan profil yang masih kosong, drafnya akan sia-sia dan kuotamu terbuang. Kuotamu belum dipakai.
                  </p>
                  <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-amber-900">
                    {profileCheck.missing.map((m) => <li key={m}>{m}</li>)}
                  </ul>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Link to="/profile" onClick={onClose} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0A5BE0] px-5 text-sm font-semibold text-white hover:bg-[#0256d3]">
                      Lengkapi profil <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                    <button type="button" onClick={checkProfile} className="min-h-11 rounded-xl border-2 border-amber-400 px-4 text-sm font-semibold text-amber-900 hover:bg-amber-100">
                      Sudah kulengkapi, periksa lagi
                    </button>
                  </div>
                </div>
              )}
              {profileCheck.state === "error" && (
                <div role="alert" className="w-full max-w-md rounded-xl border-2 border-red-200 bg-red-50 p-4 text-left text-sm text-red-700">
                  <p>{profileCheck.message} Draf belum bisa dibuat sebelum profilmu terperiksa, supaya kuota tidak terbuang.</p>
                  <button type="button" onClick={checkProfile} className="mt-2 min-h-11 rounded-lg bg-red-600 px-4 font-semibold text-white">Coba lagi</button>
                </div>
              )}

              <div className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                <Clock className="h-4 w-4" aria-hidden="true" />
                {quota ? (
                  <>Sisa kuota bulan ini: <b>{quota.remaining}</b> / {quota.quota} draf</>
                ) : (
                  <span role="status">Sisa kuota belum bisa dimuat. Server tetap membatasi kuota saat draf dibuat.</span>
                )}
              </div>
              {quotaError && !quota && (
                <button type="button" onClick={loadQuota} className="min-h-11 rounded-lg border-2 border-[#999999] px-4 text-sm font-medium hover:border-[#0A5BE0]">
                  Muat kuota lagi
                </button>
              )}
              <button
                type="button"
                onClick={generate}
                disabled={!canApply}
                className="min-h-12 px-6 rounded-xl bg-[#0A5BE0] text-white text-sm font-semibold hover:opacity-90 transition disabled:opacity-60 flex items-center gap-2"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                {appliedInfo.applyDisabled
                  ? appliedInfo.applyLabel
                  : quotaExhausted
                    ? "Kuota bulan ini habis"
                    : !profileOk
                      ? "Lengkapi profil dulu"
                      : "Buat draf dengan AI (pakai 1 kuota)"}
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {/* A draft saved earlier for this job: shown here, not made again. A new one needs a confirmation (1 quota). */}
              {existing.state === "found" && (
                <div role="status" className="rounded-xl border-2 border-[#0A5BE0]/30 bg-[#0A5BE0]/5 p-4 text-sm">
                  <p className="font-semibold">Kamu sudah punya draf untuk lowongan ini</p>
                  <p className="mt-1 text-muted-foreground">
                    Dibuat {new Date(application.created_at).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })},
                    status {applicationStatusLabel(application.status)}. Draf yang ada ditampilkan di sini dan kuota tidak terpakai.
                  </p>
                  {!canStartNewDraft(application.status) && (
                    <p className="mt-2 text-muted-foreground">{ACTIVE_APPLICATION_HINT}</p>
                  )}
                  {canApply && canStartNewDraft(application.status) && !confirmNewDraft && (
                    <button
                      type="button"
                      onClick={() => setConfirmNewDraft(true)}
                      className="mt-3 min-h-11 rounded-lg border-2 border-[#0A5BE0] px-4 text-sm font-semibold text-[#0A5BE0] hover:bg-[#0A5BE0]/5"
                    >
                      Buat draf baru (pakai 1 kuota)
                    </button>
                  )}
                  {canApply && canStartNewDraft(application.status) && confirmNewDraft && (
                    <div role="alert" className="mt-3 rounded-lg border-2 border-amber-300 bg-amber-50 p-3 text-amber-900">
                      <p>
                        Draf baru memakai 1 kuota (sisa {quotaText}). Draf yang lama tetap tersimpan di menu Lamaran. Lanjutkan?
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button type="button" onClick={generate} className="min-h-11 rounded-lg bg-[#0A5BE0] px-4 text-sm font-semibold text-white">
                          Ya, buat draf baru
                        </button>
                        <button type="button" onClick={() => setConfirmNewDraft(false)} className="min-h-11 rounded-lg border-2 border-amber-400 px-4 text-sm font-semibold">
                          Batal
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Where this letter is in the human-in-the-loop flow */}
              <HitlTrack
                stage="gate"
                caption={
                  !editable
                    ? `Lamaran ini sudah berstatus "${applicationStatusLabel(application.status)}", jadi tidak diajukan ke persetujuan lagi.`
                    : approvalId
                      ? `Menunggu persetujuanmu di halaman Persetujuan (berlaku ${APPROVAL_VALID_TEXT}). Tanpa persetujuan, agen tidak akan mengirim.`
                      : "Draf siap. Tinjau dan edit bila perlu, lalu ajukan ke persetujuan."
                }
              />

              <div
                className={`rounded-xl border p-3 text-xs ${
                  channelInfo.manualOnly
                    ? "border-amber-300 bg-amber-50 text-amber-900"
                    : "border-[#0A5BE0]/20 bg-[#0A5BE0]/5 text-[#16150F]"
                }`}
              >
                <span className="font-semibold">Jalur lamaran ({channelInfo.badgeLabel}): </span>
                <span>{channelInfo.reason}</span>
                {needsExtension && (
                  <>
                    <p className="mt-1.5 font-semibold text-[#0A5BE0]">
                      {needsLoginExtension
                        ? "Portal ini butuh Ekstensi Browser. Bila kamu mencoba tanpa ekstensi, pilih lowongan berlabel [UJI] di halaman Lowongan."
                        : "Belum memasang atau menyambungkan ekstensi? Lakukan dulu di bawah ini."}
                    </p>
                    {/* STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/extensionFromApply.test.ts) | E2E BELUM */}
                    {/* Jalan langsung ke pemasangan ekstensi dari alur Lamar (dulu hanya lewat banner /jobs yang bisa ditutup). */}
                    <Link
                      to="/settings"
                      hash="ekstensi"
                      search={approvalId ? { dari: "persetujuan" } : {}}
                      onClick={onClose}
                      data-testid="apply-connect-extension"
                      className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg border-2 border-[#0A5BE0]/30 bg-white px-3 text-sm font-semibold text-[#0A5BE0] hover:border-[#0A5BE0]"
                    >
                      Sambungkan ekstensi <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                    {/* REQ-061: jalan keluar tanpa ekstensi untuk ATS rawan CAPTCHA: buka lowongan dan lamar sendiri di situsnya. */}
                    {!needsLoginExtension && safeExternalHref(jobData?.external_url) && (
                      <a
                        href={safeExternalHref(jobData?.external_url) ?? undefined}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="apply-open-job-site"
                        className="mt-2 ml-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-[#0A5BE0] underline underline-offset-2"
                      >
                        Buka lowongan di situsnya
                      </a>
                    )}
                  </>
                )}
              </div>

              {error && (
                <div role="alert" className="rounded-xl border-2 border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>
              )}

              {/* Form answers prepared for the approval, low-confidence ones highlighted */}
              {approvalId && preparedAnswers.length > 0 && (
                <div className="rounded-xl border-2 border-[#16150F]/10 p-4">
                  <h4 className="text-sm font-semibold">Jawaban formulir yang disiapkan agen</h4>
                  <p className="mt-0.5 mb-3 text-xs text-muted-foreground">
                    {countNeedingAttention(preparedAnswers) > 0
                      ? `${countNeedingAttention(preparedAnswers)} dari ${preparedAnswers.length} perlu dicek. `
                      : "Semua berkeyakinan tinggi. "}
                    Tinjau lengkapnya di halaman Persetujuan sebelum menyetujui.
                  </p>
                  <ul className="space-y-1.5">
                    {preparedAnswers.map((a, i) => {
                      const attention = needsAttention(a);
                      return (
                        <li
                          key={i}
                          data-confidence={confidenceLevel(a.confidence)}
                          className={`flex items-start justify-between gap-3 rounded-lg px-3 py-2 text-xs ${
                            attention ? "bg-[#D9741A]/10 border border-[#D9741A]/40" : "bg-[#F5F5F5]"
                          }`}
                        >
                          <span className="min-w-0">
                            <span className="font-medium">{a.question}</span>
                            <span className="block truncate text-muted-foreground">
                              {a.answer.trim() || "(kosong)"}
                              {a.source ? ` · ${SOURCE_LABEL[a.source]}` : ""}
                            </span>
                            {/* STATUS UAT-049: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/answerReason.test.ts) | E2E BELUM */}
                            {a.reason && (
                              <span data-testid="answer-reason" className="mt-0.5 block text-muted-foreground">
                                {a.reason}
                              </span>
                            )}
                          </span>
                          <span className={`shrink-0 font-mono ${attention ? "font-semibold text-[#B45309]" : "text-muted-foreground"}`}>
                            {attention && <AlertTriangle className="mr-1 inline h-3 w-3" aria-hidden="true" />}
                            {Math.round(a.confidence * 100)}% {LEVEL_LABEL[confidenceLevel(a.confidence)]}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {/* AI Info */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <Bot className="h-3 w-3" aria-hidden="true" />
                  Model: {modelName}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  Sisa kuota: {quotaText}
                </span>
              </div>

              {/* AI Scores */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl bg-[#0A5BE0]/5 border border-[#0A5BE0]/20 p-3 text-center">
                  <Target className="h-5 w-5 mx-auto text-[#0A5BE0] mb-1" aria-hidden="true" />
                  <div className="text-lg font-bold text-[#0A5BE0]">{shownSkills.length}</div>
                  <div className="text-xs text-muted-foreground">Skill disorot AI</div>
                </div>
                <div className="rounded-xl bg-[#D2F801]/10 border border-[#D2F801]/30 p-3 text-center">
                  <Sparkles className="h-5 w-5 mx-auto text-[#16150F] mb-1" aria-hidden="true" />
                  <div className="text-lg font-bold">{matchScore !== null ? `${matchScore}%` : "—"}</div>
                  <div className="text-xs text-muted-foreground">Skor Kecocokan</div>
                  {match && <div className="text-xs text-muted-foreground">{matchCaption(match)}</div>}
                </div>
                <div className="rounded-xl bg-purple-50 border border-purple-200 p-3 text-center">
                  <Bot className="h-5 w-5 mx-auto text-purple-700 mb-1" aria-hidden="true" />
                  <div className="text-sm font-bold text-purple-700">{modelName}</div>
                  <div className="text-xs text-muted-foreground">{tier === "pro" ? "Paket Pro" : "Paket Free"}</div>
                </div>
                <div className="rounded-xl bg-green-50 border border-green-200 p-3 text-center">
                  <CheckCircle2 className="h-5 w-5 mx-auto text-green-700 mb-1" aria-hidden="true" />
                  <div className="text-lg font-bold text-green-700">Siap</div>
                  <div className="text-xs text-muted-foreground">Surat &amp; CV</div>
                </div>
              </div>

              {/* Tabs */}
              <div role="tablist" aria-label="Isi draf" className="flex gap-2 overflow-x-auto border-b border-[#E0E0E0]">
                {tabs.map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    id={`apply-tab-${tab.key}`}
                    aria-selected={activeTab === tab.key}
                    aria-controls={`apply-panel-${tab.key}`}
                    onClick={() => setActiveTab(tab.key)}
                    className={`flex min-h-11 items-center gap-1.5 whitespace-nowrap px-4 py-2.5 text-sm font-medium border-b-2 transition ${
                      activeTab === tab.key
                        ? "border-[#0A5BE0] text-[#0A5BE0]"
                        : "border-transparent text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <tab.icon className="h-4 w-4" aria-hidden="true" />
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Tab Content */}
              <div className="min-h-[200px]">
                {activeTab === "cover" && (
                  <div role="tabpanel" id="apply-panel-cover" aria-labelledby="apply-tab-cover" className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-medium flex items-center gap-1.5">
                        <Bot className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" />
                        Surat lamaran dari AI
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={isEditing ? handleCancelEdit : () => setIsEditing(true)}
                          className="min-h-11 px-3 rounded-lg border border-[#999999] text-sm font-medium hover:border-[#0A5BE0] transition flex items-center gap-1"
                        >
                          <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                          {isEditing ? "Batal" : "Sunting"}
                        </button>
                        <button
                          type="button"
                          onClick={regenerate}
                          disabled={regenerating}
                          className="min-h-11 px-3 rounded-lg bg-[#0A5BE0]/10 text-[#0A5BE0] text-sm font-medium hover:bg-[#0A5BE0]/20 transition flex items-center gap-1 disabled:opacity-60"
                        >
                          {regenerating ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
                          Tulis ulang (gratis)
                        </button>
                      </div>
                    </div>
                    {confirmRewrite && (
                      <div role="alert" className="rounded-xl border-2 border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 space-y-2">
                        <p className="font-semibold">Kamu punya editan manual pada surat lamaran. Menulis ulang akan mengganti isi yang belum diajukan.</p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => { void performRegenerate(); }}
                            disabled={regenerating}
                            className="min-h-10 rounded-lg bg-[#0A5BE0] px-3 font-semibold text-white hover:opacity-90 disabled:opacity-60"
                          >
                            Ya, tulis ulang
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRewrite(false)}
                            className="min-h-10 rounded-lg border border-amber-400 bg-white px-3 font-semibold text-amber-950 hover:bg-amber-100"
                          >
                            Batal
                          </button>
                        </div>
                      </div>
                    )}
                    {isEditing ? (
                      <div className="space-y-2">
                        <label htmlFor="apply-cover-edit" className="sr-only">Isi surat lamaran</label>
                        <textarea
                          id="apply-cover-edit"
                          value={editedCoverLetter}
                          onChange={(e) => setEditedCoverLetter(e.target.value)}
                          className="w-full h-64 p-4 rounded-xl border-2 border-[#999999] text-base md:text-sm resize-none focus:outline-none focus:border-[#0A5BE0]"
                        />
                        <button
                          type="button"
                          onClick={handleSaveEdit}
                          className="min-h-11 px-4 rounded-lg bg-[#0A5BE0] text-white text-sm font-semibold hover:opacity-90 transition"
                        >
                          Simpan Perubahan
                        </button>
                      </div>
                    ) : (
                      <div className="rounded-xl bg-[#F5F5F5] p-5 text-sm whitespace-pre-wrap leading-relaxed">
                        {editedCoverLetter || application.cover_letter}
                      </div>
                    )}
                  </div>
                )}

                {activeTab === "cv" && (
                  <div role="tabpanel" id="apply-panel-cv" aria-labelledby="apply-tab-cv" className="space-y-4">
                    <div className="rounded-xl bg-[#F5F5F5] p-5 space-y-4">
                      {/* optimizedCV.summary diisi Edge Function dengan aiNotes (catatan strategi orang ketiga), jadi tidak
                          ditampilkan di sini sebagai ringkasan profil; teks itu sudah ada di tab Strategi AI. */}
                      <div>
                        <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">Skill yang Disorot</h4>
                        <p className="mb-3 text-xs text-muted-foreground">
                          Ini daftar skill dan kata kunci dari profilmu yang paling cocok dengan lowongan ini, sebagai saran untuk CV. Bukan berkas PDF baru.
                        </p>
                        <ul className="flex flex-wrap gap-2">
                          {shownSkills.map((skill, i) => (
                            <li key={i} className="text-xs bg-[#0A5BE0]/10 text-[#0A5BE0] px-2.5 py-1 rounded-full font-medium">
                              {skill}
                            </li>
                          ))}
                        </ul>
                        {shownSkills.length === 0 && (
                          <p className="text-xs text-muted-foreground">Belum ada skill di profilmu yang cocok dengan lowongan ini.</p>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {activeTab === "strategy" && (
                  <div role="tabpanel" id="apply-panel-strategy" aria-labelledby="apply-tab-strategy" className="space-y-3">
                    {formatModelUsed(modelUsed) && (
                      <p className="text-xs text-muted-foreground">
                        Model yang menulis draf: <b>{formatModelUsed(modelUsed)}</b> ({planLabel})
                      </p>
                    )}
                    <div className="rounded-xl bg-[#F5F5F5] p-5">
                      <pre className="text-sm whitespace-pre-wrap leading-relaxed font-sans">{aiGenerated.aiNotes || "—"}</pre>
                    </div>
                    {shownSkillGaps !== null && (
                      <div className="rounded-xl border-2 border-[#FDE68A] bg-[#FFFBEB] p-4">
                        <p className="text-xs font-semibold text-[#92400E] flex items-center gap-1.5">
                          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> Skill yang diminta lowongan tetapi belum ada di profilmu
                        </p>
                        {shownSkillGaps.length > 0 ? (
                          <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Kesenjangan skill">
                            {shownSkillGaps.map((g) => (
                              <li key={g} className="text-xs bg-white border border-[#FCD34D] text-[#92400E] px-2 py-0.5 rounded-full">{g}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-1 text-xs text-[#92400E]">Model tidak melaporkan kesenjangan skill.</p>
                        )}
                        <p className="mt-2 text-xs text-[#92400E]/90">Perkiraan model bahasa, bukan hasil pengukuran. Tambahkan skill yang benar-benar kamu kuasai di halaman Profil.</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="p-5 border-t border-[#E0E0E0] space-y-3">
          {error && application && (
            <div role="alert" className="rounded-xl border-2 border-red-200 bg-red-50 p-3 text-sm text-red-700">
              <p className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </p>
            </div>
          )}
          {approvalError && (
            <div role="alert" id="apply-approval-error" className="rounded-xl border-2 border-red-200 bg-red-50 p-3 text-sm text-red-700">
              <p className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{approvalError}</span>
              </p>
            </div>
          )}
          {editable && !approvalId && application?.status === "ready" && (
            // Status ready ditulis worker sesudah mengisi formulir tanpa menekan tombol kirim.
            <p className="text-sm text-muted-foreground">
              Agen sudah pernah mengisi formulir ini tanpa mengirim. Mengajukan lagi membuat agen mengisi ulang.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 px-5 rounded-xl border-2 border-[#999999] text-sm font-medium hover:border-[#0A5BE0] transition"
            >
              {application ? "Tutup (draf tersimpan)" : "Tutup"}
            </button>
            {approvalId ? (
              // STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/reviewDeepLink.test.ts, e2e approvals-deeplink.spec) | E2E BELUM
              // Langsung membuka layar periksa draf ini di Persetujuan (bukan hanya halaman daftarnya).
              <Link
                to="/approvals"
                search={{ periksa: approvalId }}
                onClick={onClose}
                className="flex-1 min-h-11 rounded-xl bg-[#16150F] text-white text-sm font-semibold hover:-translate-y-0.5 hover:shadow-lg transition flex items-center justify-center gap-2"
              >
                <ShieldCheck className="h-4 w-4 text-[#D2F801]" aria-hidden="true" />
                Periksa sekarang
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            ) : editable && (
              <button
                type="button"
                onClick={handleRequestApproval}
                disabled={requesting}
                aria-describedby={approvalError ? "apply-approval-error" : undefined}
                className="flex-1 min-h-11 rounded-xl bg-[#16150F] text-white text-sm font-semibold hover:-translate-y-0.5 hover:shadow-lg transition disabled:opacity-60 disabled:hover:translate-y-0 flex items-center justify-center gap-2"
              >
                {requesting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ShieldCheck className="h-4 w-4 text-[#D2F801]" aria-hidden="true" />
                )}
                {requesting ? "Mengajukan..." : approvalError ? "Coba ajukan lagi" : application?.status === "ready" ? "Ajukan lagi ke Persetujuan" : "Ajukan ke Persetujuan"}
              </button>
            )}
          </div>
          {editable && (
            <p id="apply-fill-hint" className="text-xs text-muted-foreground">
              <strong className="font-semibold text-foreground">Ajukan ke Persetujuan</strong> untuk tinjau &amp; kirim lewat halaman Persetujuan.
              {/* Satu aksi utama di footer (ON-12, catatan 41). Uji isi tanpa kirim tetap ada sebagai tautan kecil. */}
              {jobData?.external_url && !channelInfo.manualOnly && !needsExtension && (
                <> Tombol{" "}
                  <button
                    type="button"
                    onClick={handleAutoApply}
                    disabled={enqueuing}
                    title="Agen membuka formulir lowongan dan mengisinya, lalu berhenti sebelum tombol kirim."
                    className="inline-flex min-h-11 items-center gap-1 font-semibold text-[#0A5BE0] underline underline-offset-2 disabled:opacity-60"
                  >
                    {enqueuing && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
                    Isi Formulir Saja
                  </button>{" "}
                  hanya mengisi formulir di server lalu berhenti sebelum mengirim, untuk melihat hasil isiannya (pantau di Antrean Agen).</>
              )}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

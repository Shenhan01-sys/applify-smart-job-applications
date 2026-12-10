/*
 * =====================================================================================================
 * LockedClaimBanner.tsx : banner pemulihan aman untuk "klaim kirim" yang macet
 * =====================================================================================================
 *
 * PERAN FILE
 * Sebelum mengirim lamaran, worker atau ekstensi "mengklaim" persetujuan di tabel `approval_submit_claims` agar lamaran tidak
 * terkirim dua kali. Bila pengirim berhenti di tengah jalan tanpa melapor, klaim bisa tertinggal terkunci. Banner kuning ini
 * menjelaskan keadaannya dan menawarkan SATU pemulihan: membuat persetujuan baru. Tidak ada tombol "sudah kukirim", dan klaim
 * lama tidak pernah dilepas sepihak, karena itu berisiko mengirim lamaran ganda.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: src/routes/approvals.tsx (di kartu persetujuan), dengan props approvalId, row (status lamaran), onResolved.
 *   - Memanggil: automationApi.resolveLockedClaim (src/services/automationApi.ts, ke backend POST /api/approvals/:id/resolve-claim);
 *     classifyClaimResolveError dan shouldShowLockedClaimBanner (src/lib/claimResolution.ts); toast dari pustaka sonner.
 *   - Tes: tests/notificationHardening.test.ts dan tests/onboardingJobsExtension.test.ts (memeriksa bahwa tidak ada pesan galat
 *     cadangan polos berawalan "Gagal").
 *
 * ANALOGI LARAVEL
 * Mirip Blade component `<x-locked-claim-banner :approval="$a" />` yang memanggil endpoint pemulihan lewat form. Bagian server-nya
 * seperti controller yang memakai DB::transaction dan kunci baris (lockForUpdate) untuk mencegah proses ganda.
 *
 * KONSEP REACT DI FILE INI
 *   - Komponen = fungsi yang mengembalikan JSX; props = argumen dari induk; useState = variabel yang bila diubah lewat setter
 *     membuat komponen dirender ulang otomatis; render ulang = fungsi dipanggil lagi dan layar menyesuaikan.
 *   - Return awal `return null` = komponen tidak menggambar apa pun (setara @if yang gagal).
 *
 * DAFTAR ISI
 *   - Props           : bentuk props.
 *   - LockedClaimBanner (export default) : komponen, berisi handler `resolve`.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa tidak ada tombol "sudah kukirim sendiri"?
 *   J: Sesi agen berjalan di browser worker yang tidak bisa dibuka pengguna, sehingga pengguna tidak bisa memverifikasi sendiri.
 *      Satu-satunya pemulihan aman adalah persetujuan baru, dengan peringatan agar memeriksa email konfirmasi dulu supaya tidak terkirim dua kali.
 *   T: Untuk apa state `done`?
 *   J: Setelah pemulihan berhasil (atau klaim ternyata sudah selesai), banner langsung disembunyikan tanpa menunggu muat ulang data,
 *      supaya klik kedua tidak membuat persetujuan baru lagi.
 *   T: Apa arti dua cabang 409 (already_done dan in_progress)?
 *   J: already_done = klaim sudah diselesaikan (klik ganda atau tab lain): banner disembunyikan, status dimuat ulang.
 *      in_progress = pengiriman ternyata masih berjalan: jangan tawarkan pemulihan, cukup muat ulang status.
 */

// useState = hook React untuk menyimpan state komponen (variabel yang memicu render ulang bila diubah).
import { useState } from "react";
// lucide-react = pustaka ikon SVG berbentuk komponen React: peringatan, spinner, muat ulang.
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
// sonner = pustaka toast (notifikasi kecil di pojok layar, seperti flash message Laravel). toast.success/info/warning menampilkannya.
import { toast } from "sonner";
// Tipe satu baris status lamaran dari agen (hanya untuk TypeScript, hilang saat build).
import type { AgentApplyRow } from "@/lib/agentApplyStatus";
// Klien HTTP ke backend Fastify (src/services/automationApi.ts).
import { automationApi } from "@/services/automationApi";
// Dua fungsi murni: classifyClaimResolveError (memilah galat pemulihan: already_done, in_progress, atau galat biasa) dan
// shouldShowLockedClaimBanner (aturan kapan banner tampil, dari claim_state dan log_status).
import { classifyClaimResolveError, shouldShowLockedClaimBanner } from "@/lib/claimResolution";

// Bentuk props: approvalId = id persetujuan; row = status lamaran (boleh null/undefined bila belum dimuat);
// onResolved = fungsi yang dipanggil setelah pemulihan agar induk memuat ulang data (boleh asinkron).
interface Props {
  approvalId: string; // id persetujuan yang klaimnya terkunci
  row: AgentApplyRow | null | undefined; // status agen terbaru (berisi claim_state)
  onResolved: () => void | Promise<void>; // callback sesudah klaim dipulihkan; induk memuat ulang
}

// Props (destructuring): approvalId, row, onResolved. Nilai kembali: null (banner disembunyikan) atau JSX kotak kuning.
// Efek samping: memanggil backend untuk membuat persetujuan baru, menampilkan toast, memanggil onResolved.
// Kalau diubah: menghapus penjaga `if (busy !== null) return` di `resolve` membuat klik ganda bisa membuat dua persetujuan baru.
/**
 * Panel pemulihan aman untuk persetujuan yang terkunci di `approval_submit_claims` karena worker/ekstensi
 * terhenti sebelum melapor. Tidak pernah melepas klaim lama yang berisiko ganda.
 */
// KONSEP: penjaga kirim ganda. Setiap percobaan kirim "mengklaim" sebuah persetujuan. Bila percobaan mati tanpa melapor, klaim tetap terkunci supaya lamaran tidak terkirim dua kali. Banner ini meminta pengguna mengecek email dulu, lalu bila belum ada konfirmasi, pengguna boleh membuat persetujuan baru (POST /api/approvals/:id/resolve-claim dengan resolution create_fresh_approval).
// Contoh output sukses: { ok: true, resolution: "create_fresh_approval", newApprovalId: "ap9" } lalu toast dan induk memuat ulang. Bila gagal: koneksi putus = pesan galat merah dan data aman; already_done (sudah dipulihkan di tab lain) = toast info lalu muat ulang; in_progress = toast peringatan. Kalau diubah: bila banner dihapus dan klaim dibuka paksa tanpa cek, lamaran bisa terkirim dua kali.
export default function LockedClaimBanner({ approvalId, row, onResolved }: Props) {
  // busy = null (tidak sibuk) atau "create_fresh_approval" (sedang membuat persetujuan baru). Dipakai mematikan tombol dan memutar ikon.
  const [busy, setBusy] = useState<"create_fresh_approval" | null>(null);
  // error = pesan galat untuk ditampilkan di kotak merah; teks kosong = tidak ada galat.
  const [error, setError] = useState("");
  // done = true setelah pemulihan selesai atau klaim sudah selesai. Aturan hooks: semua useState dipanggil dulu, baru boleh ada return awal di bawah.
  // Sesudah pemulihan berhasil (atau klaim ternyata sudah selesai), banner langsung hilang tanpa menunggu muat ulang,
  // supaya klik kedua tidak membuat persetujuan baru lagi.
  const [done, setDone] = useState(false);

  // Banner hanya tampil bila belum selesai DAN klaim memang terkunci/macet (aturan di src/lib/claimResolution.ts). `row?.x` = optional
  // chaining: aman bila row null.
  if (done || !shouldShowLockedClaimBanner(row?.claim_state, row?.log_status)) return null;

  // resolve(resolution): langkah kerja: (1) abaikan bila sedang sibuk; (2) tandai sibuk dan kosongkan galat; (3) panggil backend;
  // (4) sukses: toast, sembunyikan banner (done), minta induk memuat ulang; (5) galat: classifyClaimResolveError memilah jenisnya;
  // (6) finally: sibuk dimatikan, berhasil atau gagal. `finally` selalu jalan walau ada return/galat di atas.
  // Tidak ada tombol "sudah kukirim": sesi agen berjalan di peramban worker yang tidak bisa dibuka pengguna
  // (Hans, 25 November 2026). Satu-satunya pemulihan dari sini adalah persetujuan baru.
  const resolve = async (resolution: "create_fresh_approval") => {
    if (busy !== null) return; // cegah klik ganda
    setBusy(resolution); // tandai sedang memproses
    setError(""); // hapus galat lama
    // Mulai blok try: panggilan ke backend bisa gagal.
    try {
      // await = tunggu jawaban backend (async/await, seperti memanggil API dengan Http::post lalu menunggu hasil). Bila backend melempar galat,
      // eksekusi loncat ke blok catch.
      const res = await automationApi.resolveLockedClaim(approvalId, resolution);
      toast.success(res.newApprovalId ? "Permintaan persetujuan baru dibuat di tab Menunggu." : "Permintaan persetujuan baru siap ditinjau."); // toast sukses; pesan beda bila server mengembalikan id persetujuan baru
      setDone(true); // sembunyikan banner
      await onResolved(); // minta induk memuat ulang data
    // Tangkap galat dari backend.
    } catch (err) {
      // failure.kind salah satu dari already_done, in_progress, atau jenis lain (galat jaringan/server); argumen kedua = pesan cadangan berbahasa Indonesia.
      const failure = classifyClaimResolveError(
        err, // galat dari backend
        "Status klaim terkunci belum bisa dipulihkan. Periksa koneksi internetmu lalu coba tekan tombol di bawah lagi. Data lamaran dan persetujuanmu tidak hilang.", // pesan cadangan bila galat tidak dikenali
      );
      if (failure.kind === "already_done") { // sudah dipulihkan di tempat lain
        // 409: klaim sudah diselesaikan (klik ganda atau tab lain). Sembunyikan banner dan muat ulang status.
        toast.info(failure.message);
        setDone(true); // sembunyikan banner
        await onResolved(); // muat ulang data
      // Kasus: pemulihan sedang berjalan di tempat lain.
      } else if (failure.kind === "in_progress") {
        // 409: pengiriman masih berjalan. Jangan tawarkan pemulihan; muat ulang supaya statusnya mengikuti.
        toast.warning(failure.message);
        await onResolved(); // muat ulang data
      // Kasus lain: galat biasa.
      } else {
        setError(failure.message); // tampilkan pesan galat di banner
      }
    // finally selalu dijalankan, sukses atau gagal.
    } finally {
      setBusy(null); // selalu jalan: lepas penanda sibuk
    }
  };

  // Struktur JSX di bawah: kotak kuning > baris peringatan (ikon + penjelasan) > kotak galat merah bila `error` terisi > tombol
  // "Belum ada konfirmasi, buat persetujuan baru" (onClick memanggil resolve; mati selagi busy; ikon spinner saat busy).
  // `{error && (<p>...)}` = render bersyarat (seperti @if). Fungsi panah `() => resolve("...")` membungkus panggilan agar tidak langsung jalan saat render.
  return (
    // Kotak peringatan kuning; space-y memberi jarak antar anak.
    <div className="mt-2.5 rounded-xl border-2 border-amber-300 bg-amber-50 p-3 space-y-2.5">
      {/* Baris peringatan: ikon dan penjelasan. */}
      <div className="flex items-start gap-2 text-xs text-amber-950">
        {/* Ikon peringatan. */}
        <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
        {/* Penjelasan: klaim terkunci dan apa yang harus dicek. */}
        <p className="leading-relaxed">
          {/* Penjelasan: klaim terkunci karena percobaan sebelumnya tidak selesai melapor. */}
          Klaim pengiriman untuk persetujuan ini terkunci karena percobaan sebelumnya tidak selesai melapor.
          Cek dulu kotak masuk emailmu. Bila sudah ada email konfirmasi dari perusahaan, lamaranmu sudah terkirim, jadi
          jangan buat persetujuan baru supaya tidak terkirim dua kali.
        </p>
      </div>
      {/* Galat pemulihan, hanya bila ada. */}
      {error && (
        // Pesan galat (hanya tampil bila ada galat).
        <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
          {/* Isi galat. */}
          {error}
        </p>
      )}
      {/* Baris tombol. */}
      <div className="flex flex-wrap gap-2">
        {/* Tombol buat persetujuan baru: resolve("create_fresh_approval"); mati saat proses. */}
        <button
          // Jenis button.
          type="button"
          // Klik menjalankan pemulihan dengan membuat persetujuan baru.
          onClick={() => resolve("create_fresh_approval")}
          // Mati saat proses berjalan.
          disabled={busy !== null}
          // Kelas tampilan tombol.
          className="min-h-10 px-3 rounded-lg border-2 border-[#0A5BE0] text-[#0A5BE0] bg-white text-xs font-semibold hover:bg-[#0A5BE0]/5 transition disabled:opacity-60 inline-flex items-center gap-1.5"
        >
          {/* Ikon: spinner saat proses, selain itu ikon segarkan. */}
          {busy === "create_fresh_approval" ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
          {/* Teks tombol. */}
          Belum ada konfirmasi, buat persetujuan baru
        </button>
      </div>
    </div>
  );
}

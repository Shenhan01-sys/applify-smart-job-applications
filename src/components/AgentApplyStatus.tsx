/*
 * AgentApplyStatus.tsx - kartu "Agen pengisi formulir" di halaman Persetujuan (/approvals).
 *
 * PERAN
 * Menampilkan, untuk SATU persetujuan lamaran yang sudah disetujui, apa yang terjadi sesudahnya: agen worker atau
 * Ekstensi Browser sedang menunggu, bekerja, siap, sudah mengirim, berhenti (perlu dicek), atau gagal. Komponen ini
 * tidak menentukan statusnya sendiri; ia memanggil fungsi murni `describeAgentApply` dkk. (src/lib/agentApplyStatus.ts)
 * untuk menerjemahkan data antrean + log percobaan menjadi {label, hint, tone}, lalu menggambar hasilnya beserta
 * petunjuk lanjutan: tombol hubungkan ulang ekstensi, daftar pertanyaan yang belum dijawab, panduan login, bukti isian.
 *
 * ANALOGI LARAVEL
 * Mirip Blade partial `partials/agent-status.blade.php` yang menerima `$row` (satu baris hasil join `automation_queue` dan
 * `application_logs`) dan memilih badge serta teks lewat `@if/@elseif`. Bedanya, pemilihan teksnya dipisah ke "service"
 * murni di src/lib (mudah dites tanpa browser), sedangkan komponen ini hanya menampilkan.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipanggil oleh: src/routes/approvals.tsx (satu kartu per persetujuan di tab Menunggu/Riwayat), dengan
 *   `row={emailData.agent[request.id]}` yang dibangun oleh buildAgentApplyRows (src/lib/agentApplyRows.ts) dari tabel
 *   automation_queue dan application_logs.
 * - Memanggil: NotQueuedNotice (jalur tanpa antrean), AgentNextSteps (daftar langkah dari ekstensi), AgentEvidence
 *   (bukti tangkapan layar dan isian), ExtensionReconnectButton (hubungkan ulang ekstensi).
 * - Komponen ini HANYA MEMBACA dan menampilkan. Tidak ada tombol di sini yang mengirim lamaran.
 *
 * DAFTAR ISI FILE
 * - TONE            : peta nada status -> kelas warna Tailwind badge.
 * - ToneIcon        : ikon kecil sesuai nada.
 * - AgentApplyStatus: komponen utama (default export).
 *
 * KONSEP REACT YANG MUNCUL DI FILE INI
 * - props = argumen komponen; yang bertanda `?` opsional dan punya nilai bawaan (`notQueued = null`, dst.) bila tidak dikirim.
 * - state (useState) = variabel lokal; mengubahnya (lewat setter) memicu render ulang.
 * - Render bersyarat: `{kondisi && <tag/>}` menampilkan tag hanya bila kondisi benar (mirip `@if` di Blade);
 *   `a ? b : c` memilih salah satu.
 * - Daftar: `array.map(item => <li key=...>)` = perulangan penghasil elemen (mirip `@foreach`); `key` wajib unik.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Dari mana kartu tahu agen sudah mengirim lamaran?"
 *    Jawab: bukan dari komponen ini. Statusnya dihitung describeAgentApply dari log percobaan (log_status, verdict cek
 *    kirim) dan status antrean; status antrean saja hanya berarti tugas selesai, bukan lamaran terkirim.
 * 2. "Kenapa ada tiga keadaan 'belum ada baris' (belum dijalankan, belum terbaca, memuat)?"
 *    Jawab: agar kartu tidak menulis 'Agen belum dijalankan' ketika kueri antrean gagal (agentKnown=false) atau masih
 *    berjalan (agentLoading=true). Lihat cabang `view` di bawah.
 * 3. "Apa bedanya `expired` dan status gagal?"
 *    Jawab: expired = masa berlaku persetujuan habis; tidak ada tindak lanjut selain mengajukan ulang dari /jobs.
 * 4. "Apakah kartu ini bisa mengirim lamaran?"
 *    Jawab: tidak. Pengiriman dilakukan worker atau ekstensi sesudah persetujuan; kartu ini hanya menampilkan statusnya.
 */

// lucide-react = pustaka ikon SVG; tiap nama adalah komponen React. AlertCircle/Bot/CheckCircle2/Clock/Loader2/XCircle dipakai
// di ToneIcon dan judul kartu; ExternalLink untuk tautan yang membuka tab baru.
import { AlertCircle, Bot, CheckCircle2, Clock, ExternalLink, Loader2, XCircle } from "lucide-react";
// useState = hook bawaan React untuk state lokal (di sini hanya `reconnected`: apakah tombol Hubungkan ulang ekstensi sudah berhasil).
import { useState } from "react";
// Link dari TanStack Router = tag tautan untuk pindah halaman tanpa memuat ulang browser (dipakai untuk tombol "Ajukan lagi" ke /jobs).
import { Link } from "@tanstack/react-router";
// Logika status agen (src/lib/agentApplyStatus.ts): fungsi murni tanpa React, jadi bisa dites dengan node --test.
// - describeAgentApply/describeExpiredApproval/describeSentApproval/describeLoadingAgent/describeUnreadAgent : membuat {label, hint, tone} dari data.
// - describeHandoffReason : alasan worker menyerahkan pengisian ke ekstensi (google_login, file_upload, captcha, missing_required).
// - isAgentApplyActive : true bila tugas masih berjalan (pending/processing).
// - awaitingLoginState, resolveLoginTabUrl, loginTabInstruction : mengurus keadaan "menunggu login di tab browser".
// - AGENT_EXPIRED_ACTION_LABEL, OPEN_JOB_PAGE_HINT, OPEN_JOB_PAGE_LABEL : teks tombol/petunjuk bersama.
// - `type ...` : impor khusus tipe TypeScript (AgentApplyRow = bentuk satu baris data, AgentApplyTone = nada status, SentVia = jalur terkirim).
import {
  AGENT_EXPIRED_ACTION_LABEL, // label tombol "ajukan lagi" untuk persetujuan kedaluwarsa
  loginTabInstruction, // kalimat petunjuk masuk (login) di tab lowongan
  OPEN_JOB_PAGE_HINT, // petunjuk membuka halaman lowongan
  OPEN_JOB_PAGE_LABEL, // label tautan membuka halaman lowongan
  awaitingLoginState, // menilai apakah agen menunggu pengguna masuk (login)
  describeAgentApply, // mengubah baris agen menjadi tampilan { label, tone, hint, waitReason }
  describeExpiredApproval, // tampilan untuk persetujuan kedaluwarsa
  describeHandoffReason, // alasan agen mengalihkan pekerjaan ke ekstensi
  describeLoadingAgent, // tampilan saat status agen sedang dimuat
  describeSentApproval, // tampilan bila lamaran sudah terkirim lewat jalur tertentu
  describeUnreadAgent, // tampilan bila status agen tidak terbaca
  isAgentApplyActive, // apakah tugas agen masih berjalan
  resolveLoginTabUrl, // menentukan alamat tab untuk masuk
  type AgentApplyRow, // tipe baris status agen
  type AgentApplyTone, // tipe nada tampilan (waiting, working, ready, sent, unverified, manual, failed, none)
  type SentVia, // tipe jalur kirim
// Akhir impor dari "@/lib/agentApplyStatus".
} from "@/lib/agentApplyStatus";
// src/lib/agentEvidence.ts: pembersih/pemformat bukti dari log agen. describeAutoConsents = ringkasan persetujuan data pribadi yang dicentang
// otomatis; describeDocumentsAttached = kalimat jenis berkas yang terlampir; hasAgentEvidence = apakah ada tangkapan layar atau isian untuk ditampilkan.
import { describeAutoConsents, describeDocumentsAttached, hasAgentEvidence } from "@/lib/agentEvidence";
// Menentukan apakah situs dikecualikan dari kirim otomatis (kind "not_allowed"). Dipakai di sini hanya untuk tidak mengulang petunjuk yang sudah ada di panel "Kirim sendiri".
import { manualSubmitState } from "@/lib/manualSubmit";
// True bila alasan tugas ekstensi menunggu (izin situs, tidak ada ekstensi aktif, token kedaluwarsa) bisa diperbaiki dengan tombol Hubungkan ulang ekstensi.
import { reconnectFixesWait } from "@/lib/extensionWaitReason";
// Teks sukses setelah ekstensi tersambung ulang.
import { EXTENSION_RECONNECTED_TEXT } from "@/lib/extensionLink";
// Tombol yang membuat token ekstensi baru dan menitipkannya ke ekstensi tanpa pindah halaman (src/components/ExtensionReconnectButton.tsx).
import { ExtensionReconnectButton } from "@/components/ExtensionReconnectButton";
// Blok "Bukti dari agen": tangkapan layar dan daftar isian yang diisi agen (src/components/AgentEvidence.tsx).
import AgentEvidence from "@/components/AgentEvidence";
// Daftar bernomor "Langkah berikutnya" saat ekstensi berhenti sebelum kirim (src/components/AgentNextSteps.tsx).
import AgentNextSteps from "@/components/AgentNextSteps";
// Membangun daftar langkah dari details.next_steps log ekstensi; mengembalikan null bila tidak ada langkah.
import { nextStepGuideFor } from "@/lib/nextStepsGuide";
// Pengganti kartu ini bagi persetujuan yang sengaja tidak diantre (LinkedIn, email langsung) (src/components/NotQueuedNotice.tsx).
import NotQueuedNotice from "@/components/NotQueuedNotice";
// Tipe TypeScript untuk jalur tanpa antrean ("manual" atau "email"); hilang saat dikompilasi.
import type { NotQueuedRoute } from "@/lib/approveOutcome";

/**
 * Peta nada status -> kelas Tailwind untuk warna lencana (latar, teks, garis tepi).
 *
 * Tipe `Record<AgentApplyTone, string>` = objek yang WAJIB punya semua kunci AgentApplyTone (waiting, working, ready, sent,
 * unverified, manual, failed, none); bila satu nada baru ditambah di agentApplyStatus.ts tetapi lupa di sini, TypeScript menolak.
 * Aturan warna: kuning (amber) = perlu perhatian/menunggu/perlu dicek, biru = sedang bekerja, hijau = siap atau terkirim,
 * merah = gagal, abu = tidak ada status.
 * Kalau diubah: hanya mengubah warna lencana; tidak mengubah teks atau logika status.
 */
const TONE: Record<AgentApplyTone, string> = {
  waiting: "bg-amber-100 text-amber-900 border-amber-300", // nada menunggu: kuning
  working: "bg-blue-100 text-blue-900 border-blue-300", // nada bekerja: biru
  ready: "bg-green-100 text-green-900 border-green-300", // nada siap: hijau
  sent: "bg-green-100 text-green-900 border-green-300", // nada terkirim: hijau
  unverified: "bg-amber-100 text-amber-900 border-amber-300", // nada belum terverifikasi: kuning
  manual: "bg-amber-100 text-amber-900 border-amber-300", // nada manual: kuning
  failed: "bg-red-100 text-red-900 border-red-300", // nada gagal: merah
  none: "bg-gray-100 text-gray-800 border-gray-300", // nada tanpa status: abu
};

/**
 * Ikon kecil di dalam lencana status sesuai nadanya.
 *
 * @param tone nada status.
 * @returns komponen ikon: spinner berputar (working), centang (ready/sent), silang (failed), tanda seru (manual/unverified), jam (lainnya).
 * Urutan `if` penting: pencocokan pertama yang benar langsung `return`, sisanya jatuh ke ikon jam (waiting, none).
 * `aria-hidden="true"` menyembunyikan ikon dari pembaca layar karena teks label di sebelahnya sudah menjelaskan.
 */
function ToneIcon({ tone }: { tone: AgentApplyTone }) {
  if (tone === "working") return <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />; // bekerja: ikon spinner berputar
  if (tone === "ready" || tone === "sent") return <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />; // siap atau terkirim: ikon centang
  if (tone === "failed") return <XCircle className="h-3.5 w-3.5" aria-hidden="true" />; // gagal: ikon silang
  if (tone === "manual" || tone === "unverified") return <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />; // manual atau belum terverifikasi: ikon peringatan
  return <Clock className="h-3.5 w-3.5" aria-hidden="true" />; // sisanya: ikon jam
}

/**
 * Kartu status agen untuk satu persetujuan (komponen utama file ini).
 *
 * @param row                     baris status agen (AgentApplyRow) gabungan antrean + log percobaan; null/undefined = belum ada tugas.
 * @param jobUrl                  tautan lowongan asal, dipakai tombol "Buka halaman lowongan" dan panduan langkah.
 * @param notQueued               jalur tanpa antrean ("manual"/"email"); bila diisi dan row kosong, kartu diganti NotQueuedNotice.
 * @param expired                 true = masa berlaku persetujuan habis; hanya penjelasan dan tombol ajukan lagi.
 * @param sentVia                 jalur terkirim yang sudah tercatat ("email" | "agent" | "manual"); menimpa teks percobaan lama.
 * @param agentKnown              false = kueri status agen gagal/belum terbaca (jangan tulis "belum dijalankan").
 * @param agentLoading            true = bacaan status pertama masih berjalan.
 * @param onExtensionReconnected  callback ke induk (approvals.tsx) supaya status tugas dimuat ulang sesudah hubungkan ulang berhasil.
 * @returns JSX: kotak kartu dengan judul + lencana, petunjuk, pertanyaan yang belum terjawab, panduan login, berkas, persetujuan otomatis, bukti.
 *
 * Langkah kerja:
 * 1. Bila `notQueued` dan tidak ada `row`: kembalikan NotQueuedNotice (selesai).
 * 2. Tentukan `view` {label, hint, tone, waitReason?} dengan prioritas: sentOverride > expired > memuat > belum terbaca > describeAgentApply.
 * 3. Turunkan penanda tambahan: handoff (pertanyaan yang diserahkan ke ekstensi), nextSteps, showHint, documents, autoConsent, loginWaiting.
 * 4. Gambar bagian-bagian itu secara bersyarat (lihat peta JSX di atas `return`).
 *
 * Kasus tepi: `row` null dan `agentKnown` true -> describeAgentApply(null) memberi teks "belum dijalankan"; expired mengalahkan
 * semua; sentOverride (jalur terkirim sudah tercatat) mengalahkan expired.
 * Efek samping: hanya satu, setReconnected(true) lalu memanggil `onExtensionReconnected`. Selain itu komponen ini hanya membaca prop.
 * Kalau diubah: menukar urutan prioritas `view` bisa menampilkan "Agen belum dijalankan" padahal lamaran sudah terkirim;
 * menghapus guard `!sentOverride` pada documents/autoConsent/evidence membuat bukti percobaan lama muncul di lamaran yang sudah ditandai terkirim.
 */
/**
 * Apa yang dikerjakan agen pengisi formulir sesudah lamaran disetujui. Tampil di kartu persetujuan yang sudah disetujui (tab Menunggu atau Riwayat),
 * di atas opsi email, supaya jalur utama (agen mengisi formulir lowongan) terlihat lebih dulu. Bila log
 * percobaan punya bukti (tangkapan layar atau daftar isian), blok "Bukti dari agen" ikut tampil.
 */
export default function AgentApplyStatus({
  row, // baris status agen terbaru (null = belum ada)
  jobUrl, // alamat lowongan
  notQueued = null, // rute bila lowongan tidak diantre ke agen
  expired = false, // true bila persetujuan sudah kedaluwarsa
  sentVia = null, // jalur yang dipakai bila lamaran sudah terkirim
  agentKnown = true, // true bila status agen berhasil dibaca
  agentLoading = false, // true bila status agen sedang dimuat
  onExtensionReconnected, // callback sesudah ekstensi tersambung ulang
// Penutup destruktur parameter; lanjut ke tipe props.
}: {
  // Props: baris percobaan agen terbaru (boleh kosong).
  row: AgentApplyRow | null | undefined;
  /** false = status agen belum terbaca (kueri antrean gagal): tanpa baris, kartu tidak boleh berkata "Agen belum dijalankan". */
  agentKnown?: boolean;
  /** true = bacaan status agen pertama masih berjalan (UAT-055): "Memuat status agen...", bukan "belum terbaca". */
  agentLoading?: boolean;
  jobUrl?: string | null; // alamat lowongan opsional
  /** Masa berlaku persetujuan habis dan agen tidak bekerja lagi: tanpa langkah lanjutan, hanya penjelasan dan tautan ajukan lagi. */
  expired?: boolean;
  /** Persetujuan ini sengaja tidak diantre (LinkedIn, email langsung). Tanpa percobaan agen, kartu ini diganti penjelasan jalurnya. */
  notQueued?: NotQueuedRoute | null;
  /** Persetujuan sudah tercatat terkirim lewat jalur ini. Bila percobaan agen terbaru bukan hasil terkirim, teks percobaan lama diganti. */
  sentVia?: SentVia | null;
  /** Dipanggil sesudah tombol Hubungkan ulang ekstensi berhasil (ekstensi menjawab ack): induk memuat ulang status tugas. */
  onExtensionReconnected?: () => void;
// Penutup tipe props dan awal isi fungsi.
}) {
  // useState(false) mengembalikan [nilai, setter]. `reconnected` = tombol hubungkan ulang pernah sukses di kartu ini. Disimpan sebagai state
  // (bukan dihitung ulang) karena petunjuk "ekstensi tidak tersambung" hilang sendiri sesudah status dimuat ulang, sedangkan pesan sukses harus tetap terlihat.
  // UAT-048: pesan sukses bertahan walau petunjuk "ekstensi tidak tersambung" sudah hilang sesudah muat ulang status.
  const [reconnected, setReconnected] = useState(false);
  // Early return: bila persetujuan ini sengaja tidak diantre dan tidak ada percobaan agen, seluruh kartu diganti penjelasan jalur (kode di bawahnya tidak jalan).
  // Catatan aturan hook: return bersyarat harus SESUDAH semua hook. Satu-satunya hook di komponen ini (useState di atas) sudah dipanggil, jadi aman.
  if (notQueued && !row) return <NotQueuedNotice route={notQueued} jobUrl={jobUrl} />;
  // Bila persetujuan sudah tercatat terkirim lewat `sentVia` (dan tidak kedaluwarsa), pakai teks "Terkirim" menggantikan teks percobaan lama.
  // describeSentApproval mengembalikan null bila percobaan terbaru memang sudah hasil terkirim, sehingga describeAgentApply tetap dipakai.
  const sentOverride = !expired && sentVia ? describeSentApproval(row, sentVia) : null;
  // Rantai ternary (a ? b : c ? d : ...) = if-elseif bersarang dalam satu ekspresi. Urutan prioritasnya:
  // 1) sentOverride  2) expired -> describeExpiredApproval  3) tanpa baris + status belum terbaca + sedang memuat -> describeLoadingAgent
  // 4) tanpa baris + status belum terbaca -> describeUnreadAgent  5) selain itu -> describeAgentApply(row).
  // `??` (nullish coalescing) membuat sentOverride dipakai hanya bila bukan null.
  const view = sentOverride ?? (expired ? describeExpiredApproval() : !row && !agentKnown && agentLoading ? describeLoadingAgent() : !row && !agentKnown ? describeUnreadAgent() : describeAgentApply(row));
  // Hanya diisi bila: tidak kedaluwarsa, tidak ada override terkirim, baris punya handoff_context (worker menyerahkan ke ekstensi), dan tugas ekstensinya masih aktif.
  // Hasilnya objek {handoff_reason, labels[]} atau null; dipakai untuk menampilkan daftar pertanyaan yang belum terjawab.
  // Tugas ekstensi hasil pengalihan sedang menunggu: formulir jawabannya disembunyikan selama tugas aktif, jadi pertanyaan yang kosong ditampilkan sebagai daftar.
  const handoff = !expired && !sentOverride && row?.handoff_context && isAgentApplyActive(row) ? row.handoff_context : null;
  // Daftar langkah dari ekstensi. null bila kedaluwarsa atau ada override terkirim; selain itu nextStepGuideFor hanya mengembalikan daftar
  // untuk baris channel "extension" yang nadanya "ready" (berhenti sebelum kirim) dan membawa next_steps, kalau tidak null.
  // Berhenti sebelum kirim dengan langkah dari ekstensi: daftar bernomor menggantikan kalimat umumnya.
  const nextSteps = expired || sentOverride ? null : nextStepGuideFor(row, view.tone);
  // `!!view.hint` mengubah string menjadi boolean (true bila tidak kosong). Kalimat petunjuk umum ditampilkan hanya bila: ada hint, tidak ada daftar langkah, dan
  // (kedaluwarsa atau situs BUKAN yang dikecualikan dari kirim otomatis). `manualSubmitState(row)?.kind` memakai optional chaining karena fungsi bisa mengembalikan null.
  // Situs belum diizinkan kirim otomatis: panel "Kirim sendiri di situs lowongan" di bawah kartu ini sudah menjelaskannya,
  // jadi kalimat umum "berhenti sebelum kirim" tidak diulang.
  const showHint = !!view.hint && !nextSteps && (expired || manualSubmitState(row)?.kind !== "not_allowed");
  // Hanya untuk baris dari Ekstensi Browser (`channel === "extension"`): kalimat tentang jenis berkas yang terlampir (CV, cover letter, dst.), tanpa nama/jalur berkas.
  // Hasilnya null untuk jalur lain atau bila tidak ada data.
  // Hanya log Ekstensi Browser yang mencatat berkas terpasang (details.documents_attached). Hanya jenisnya, tanpa nama atau jalur berkas.
  const documents = !sentOverride && row?.channel === "extension" ? describeDocumentsAttached(row.documents_attached) : null;
  // Ringkasan persetujuan pemrosesan data pribadi yang dicentang otomatis oleh ekstensi (hanya baris channel "extension"); {headline, labels[]} atau null.
  // STATUS REQ-065: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-04 oleh Claude (SmartRecruiters Cermati.com Software Engineer In Test Automation Testing, persetujuan fe7a8dd2 terkirim, bukti vault 51) | BEKU: jangan ubah
  // Persetujuan pemrosesan data pribadi wajib yang dicentang otomatis (details.auto_consents pada log ekstensi). Hanya-baca.
  const autoConsent = !sentOverride && row?.channel === "extension" ? describeAutoConsents(row.auto_consents) : null;
  // True saat ekstensi menunggu pengguna login/daftar/lengkapi profil di tab lowongan dan batas waktunya (awaiting_until) belum lewat.
  // `.waiting` mengambil satu properti dari objek hasil awaitingLoginState.
  const loginWaiting = !expired && awaitingLoginState(row).waiting;
  // Tautan cadangan untuk membuka tab login sendiri bila tab dari ekstensi tidak ketemu. Bila login_url berada di host OAuth eksternal, dipilih halaman lowongan asal
  // (lihat resolveLoginTabUrl). Hanya dihitung saat `loginWaiting`, selain itu null.
  const openLoginUrl = loginWaiting ? resolveLoginTabUrl(row, jobUrl) : null;
  // Peta JSX (komentar tidak boleh di dalam markup). Satu kotak <div aria-live="polite"> (pembaca layar mengumumkan perubahan isinya) berisi, berurutan:
  // 1. Baris judul: ikon Bot + "Agen pengisi formulir" di kiri, lencana status {ToneIcon + view.label} di kanan; warna dari TONE[view.tone].
  // 2. Kotak kuning petunjuk tugas ekstensi (showHint && waitReason): teks hint + tombol Hubungkan ulang bila reconnectFixesWait.
  // 3. Pesan sukses hubungkan ulang (reconnected, tugas masih pending, dan tidak ada waitReason lagi).
  // 4. Petunjuk biasa (showHint tanpa waitReason).
  // 5. Blok pertanyaan yang diserahkan ke ekstensi (handoff): alasan + daftar bernomor `<ol>` dari handoff.labels.
  // 6. Tombol "Ajukan lagi dari Lowongan" (expired) ke /jobs.
  // 7. AgentNextSteps (nextSteps), kotak panduan login (loginWaiting) dengan tautan buka halaman lowongan (target _blank + rel noopener noreferrer
  //    supaya tab baru tidak bisa mengendalikan tab ini), kalimat berkas terlampir (documents), daftar persetujuan otomatis (autoConsent),
  //    dan AgentEvidence bila row punya bukti (hasAgentEvidence) dan bukan override terkirim.
  // `data-testid` = penanda untuk tes otomatis (Playwright), tidak berpengaruh ke tampilan.
  return (
    // Wadah (kelas Tailwind).
    <div className="mt-3 rounded-xl border-2 border-black/[8%] bg-white px-3 py-2.5" aria-live="polite">
      {/* Baris judul dan lencana status. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Judul "Agen pengisi formulir". */}
        <span className="inline-flex items-center gap-2 text-xs font-semibold">
          {/* Ikon robot dan teks judul. */}
          <Bot className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" /> Agen pengisi formulir
        </span>
        {/* Lencana status: warna dari TONE menurut nada. */}
        <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold ${TONE[view.tone]}`}>
          {/* Ikon sesuai nada dan label status. */}
          <ToneIcon tone={view.tone} /> {view.label}
        </span>
      </div>
      {/* Petunjuk khusus saat menunggu ekstensi, hanya bila ada alasan tunggu. */}
      {showHint && view.waitReason && (
        // Wadah (kelas Tailwind).
        <div className="mt-2 rounded-lg border-2 border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
          {/* Teks petunjuk; data-wait-reason dipakai tes. */}
          <p data-testid="extension-wait-hint" data-wait-reason={view.waitReason}>
            {/* Isi petunjuk. */}
            {view.hint}
          </p>
          {/* STATUS UAT-048: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/extensionLink.test.ts) | E2E BELUM */}
          {reconnectFixesWait(view.waitReason) && (
            // Komponen ExtensionReconnectButton.
            <ExtensionReconnectButton
              // Setelah ekstensi tersambung ulang:
              // Tandai sudah tersambung ulang (state reconnected).
              // Beri tahu induk supaya memuat ulang status.
              onReconnected={() => {
                setReconnected(true);
                onExtensionReconnected?.();
              }}
            />
          )}
        </div>
      )}
      {/* Catatan sukses setelah ekstensi tersambung ulang dan agen belum mulai. */}
      {reconnected && row?.status === "pending" && !view.waitReason && (
        // Paragraf (pesan status (role status); penanda tes extension-reconnect-done; kelas Tailwind).
        <p role="status" data-testid="extension-reconnect-done" className="mt-2 rounded-lg border-2 border-emerald-200 bg-emerald-50 px-3 py-2 text-xs leading-relaxed text-emerald-900">
          {/* Teks catatan. */}
          {EXTENSION_RECONNECTED_TEXT}
        </p>
      )}
      {/* Petunjuk biasa bila tidak ada alasan tunggu khusus. */}
      {showHint && !view.waitReason && <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">{view.hint}</p>}
      {/* Bila agen berhenti karena butuh jawaban dari pengguna (handoff): tampilkan kotak penjelasan. */}
      {handoff && (
        // Wadah (penanda tes handoff-questions; kelas Tailwind).
        <div data-testid="handoff-questions" data-handoff-reason={handoff.handoff_reason ?? ""} className="mt-2 rounded-lg border-2 border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
          {/* Judul kotak pengalihan ke ekstensi. */}
          <p className="font-semibold">Agen berhenti sebelum kirim dan mengalihkannya ke Ekstensi Browser</p>
          {/* Alasan pengalihan dan daftar pertanyaan. */}
          <p className="mt-0.5">
            {/* Alasan handoff dalam bahasa Indonesia. */}
            Alasannya: {describeHandoffReason(handoff.handoff_reason)}.
            {/* Kalimat tergantung ada tidaknya daftar pertanyaan. */}
            {handoff.labels.length > 0 ? " Pertanyaan yang belum terjawab:" : " Ekstensi akan menunjukkan isian yang perlu kamu lengkapi."}
          </p>
          {/* Daftar pertanyaan belum terjawab, hanya bila ada. */}
          {handoff.labels.length > 0 && (
            // Daftar bernomor (kelas Tailwind).
            <ol className="mt-1 list-decimal space-y-0.5 break-words pl-5">
              {/* Satu butir per pertanyaan; key memakai indeks. */}
              {handoff.labels.map((label, i) => (
                // Butir daftar (key unik untuk React).
                <li key={i}>{label}</li>
              ))}
            </ol>
          )}
        </div>
      )}
      {/* Tautan "ajukan lagi" untuk persetujuan kedaluwarsa. */}
      {expired && (
        // Paragraf (kelas Tailwind).
        <p className="mt-2">
          {/* Tautan ke halaman Lowongan. */}
          <Link
            // Tujuan tautan: "/jobs".
            to="/jobs"
            // Penanda untuk tes otomatis.
            data-testid="expired-reapply"
            // Kelas tampilan (Tailwind CSS).
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border-2 border-[#0A5BE0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0A5BE0] transition-colors hover:bg-[#0A5BE0]/5"
          >
            {/* Teks tautan. */}
            {AGENT_EXPIRED_ACTION_LABEL}
          </Link>
        </p>
      )}
      {/* Panduan langkah berikutnya, hanya bila ada. */}
      {nextSteps && <AgentNextSteps items={nextSteps} jobUrl={jobUrl} />}
      {/* Panduan masuk di tab lowongan, hanya bila agen menunggu login. */}
      {loginWaiting && (
        // Wadah (penanda tes login-tab-guide; kelas Tailwind).
        <div className="mt-2 rounded-lg border-2 border-amber-200 bg-amber-50 px-3 py-2" data-testid="login-tab-guide">
          {/* Instruksi masuk sesuai jenis pengalihan. */}
          <p className="text-xs leading-relaxed text-amber-900">{loginTabInstruction(row?.handoff_kind)}</p>
          {/* Tautan buka lowongan, hanya bila alamatnya sah. */}
          {openLoginUrl && (
            // Paragraf (kelas Tailwind).
            <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-amber-900">
              {/* Petunjuk membuka halaman lowongan. */}
              <span>{OPEN_JOB_PAGE_HINT}</span>
              {/* Tautan ke tab lowongan: target _blank membuka tab baru; rel noopener noreferrer mencegah tab itu mengakses halaman ini. */}
              <a
                // Tujuan tautan: openLoginUrl.
                href={openLoginUrl}
                // Buka di tab baru.
                // Keamanan tautan keluar (tanpa akses ke jendela asal).
                target="_blank"
                rel="noopener noreferrer"
                // Penanda untuk tes otomatis.
                data-testid="open-login-tab"
                // Kelas tampilan (Tailwind CSS).
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border-2 border-amber-300 bg-white px-3 py-1.5 font-semibold hover:bg-amber-100 transition-colors"
              >
                {/* Teks tautan dan ikon. */}
                {OPEN_JOB_PAGE_LABEL} <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </p>
          )}
        </div>
      )}
      {/* Daftar dokumen yang dilampirkan ekstensi, hanya bila ada. */}
      {documents && (
        // Paragraf (penanda tes agent-documents; kelas Tailwind).
        <p data-testid="agent-documents" className="mt-1.5 text-xs text-muted-foreground leading-relaxed">
          {/* Teks dokumen. */}
          {documents}
        </p>
      )}
      {/* Persetujuan otomatis yang dicentang ekstensi, hanya bila ada. */}
      {autoConsent && (
        // Wadah (penanda tes agent-auto-consent; kelas Tailwind).
        <div data-testid="agent-auto-consent" className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
          {/* Judul ringkasan. */}
          <p className="font-medium">{autoConsent.headline}</p>
          {/* Daftar persetujuan. */}
          <ul className="mt-0.5 space-y-0.5">
            {/* Satu butir per persetujuan. */}
            {autoConsent.labels.map((label, i) => (
              // Butir daftar (key unik untuk React; kelas Tailwind).
              <li key={i} className="break-words">
                {/* Teks persetujuan. */}
                {label}
              </li>
            ))}
          </ul>
        </div>
      )}
      {/* Bukti kerja agen (tangkapan layar dan isian), hanya bila ada. */}
      {row && !sentOverride && hasAgentEvidence(row) && (
        // Komponen AgentEvidence.
        <AgentEvidence screenshots={row.screenshots} filledFields={row.filled_fields} loggedAt={row.logged_at} />
      )}
    </div>
  );
}

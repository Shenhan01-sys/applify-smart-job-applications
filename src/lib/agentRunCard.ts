/*
 * BERKAS: src/lib/agentRunCard.ts
 *
 * PERAN
 * Logika murni (tanpa React, tanpa panggilan jaringan) yang mengubah satu baris tabel `extension_agent_runs` menjadi
 * "tampilan kartu": judul, isi teks, nada warna, apakah kartu meminta jawaban, dan apakah tombol Lanjutkan muncul.
 * Komponen React hanya menggambar hasilnya. Memisahkan "keputusan tampilan" dari "menggambar tampilan" membuat logika
 * ini bisa dites dengan `node --test` tanpa membuka browser.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipakai oleh src/components/AgentRunCard.tsx, kartu kecil di halaman /approvals (tahap setelah pengguna menekan
 *   Setujui pada lowongan yang dikerjakan Ekstensi Browser). Komponen itu mengambil baris terbaru lewat
 *   src/services/agentRunService.ts (loadLatestAgentRun, query ke tabel `extension_agent_runs`), lalu memanggil
 *   agentRunCardView(row, formFacts) di berkas ini.
 * - Baris `extension_agent_runs` ditulis oleh backend (backend/services/agent-run.service.ts) berdasarkan langkah yang
 *   dikirim ekstensi (extension/src/background/). Berkas ini hanya MEMBACA bentuk barisnya, tidak menulis apa pun.
 * - Meminjam tipe dan fungsi dari src/lib/agentEvidence.ts (tipe AgentLogFacts) dan src/lib/formQuestions.ts
 *   (questionsToAnswer, isRequiredQuestion).
 * - Tes: tests/agentRunCardReq048.test.ts dan tests/uat055ElevenLabsCard.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Mirip "API Resource" atau accessor di Laravel: satu baris model Eloquent (AgentRun) diubah menjadi array yang sudah siap
 * ditampilkan di Blade. `extension_agent_runs` itu seperti tabel MySQL biasa; satu persetujuan bisa punya beberapa baris
 * (jalan agen), dan kartu hanya mengambil yang terbaru (ORDER BY created_at DESC LIMIT 1).
 *
 * DAFTAR ISI
 * - AgentRunRow: bentuk satu baris `extension_agent_runs` yang dibaca frontend.
 * - AgentRunCardView: bentuk keluaran (apa yang digambar kartu).
 * - AGENT_RUN_POLL_MS: jeda polling 5 detik.
 * - TAKEOVER_INSTRUCTION, INPUT_INSTRUCTION: teks petunjuk tetap.
 * - REASON_TEXT: kamus kode alasan berhenti menjadi kalimat Indonesia.
 * - tokenText(): teks "Token terpakai X dari Y".
 * - AgentRunFormFacts, formGapLabels(), formLogCoversRun(): pemeriksa silang klaim "selesai" dari model dengan log isian.
 * - agentRunCardView(): fungsi utama (percabangan status dan outcome).
 * - shouldPollAgentRun(): kapan komponen perlu mengecek ulang ke database.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa logika ini dipisah dari komponen React?"
 *    Karena murni (masukan sama selalu menghasilkan keluaran sama), jadi gampang dites otomatis tanpa browser dan tanpa
 *    database. Komponen cukup memanggil fungsi ini lalu menggambar.
 * 2. "Apa yang terjadi bila agen melapor selesai tetapi masih ada kolom wajib kosong?"
 *    Cabang outcome "success" memeriksa log isian (formFacts). Bila ada kolom wajib kosong, kartu menampilkan nada
 *    "warning" dan menyatakan lamaran belum terkirim. Log mengalahkan klaim model (perbaikan UAT-055).
 * 3. "Dari mana kartu tahu harus memeriksa ulang?"
 *    Komponen memakai polling: selama shouldPollAgentRun() true, ia membaca ulang baris tiap AGENT_RUN_POLL_MS (5 detik).
 *    Polling berhenti saat status "finished".
 * 4. "Apakah Applify mengetik password pengguna?"
 *    Tidak. Pada ask_kind "takeover", petunjuk (TAKEOVER_INSTRUCTION) meminta pengguna mengetik sendiri password, OTP,
 *    atau CAPTCHA di tab lowongan, lalu menekan Lanjutkan.
 */
// STATUS REQ-048: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/agentRunCardReq048.test.ts) | E2E BELUM
/**
 * Tampilan kartu jalan agen ekstensi di /approvals (REQ-040/REQ-048). Sumber: baris `extension_agent_runs` milik
 * pengguna (RLS baca-sendiri). Kartu menjelaskan apa yang ditunggu agen dan, bila agen berhenti, alasannya dengan
 * kalimat jelas, bukan buntu tanpa keterangan.
 */

// `import type` = impor khusus tipe TypeScript. Barisnya dihapus saat dikompilasi, jadi tidak ada beban di runtime.
// AgentLogFacts = bentuk "fakta" yang diturunkan dari satu baris log percobaan (application_logs), didefinisikan di
// src/lib/agentEvidence.ts. Ekstensi `.ts` ditulis eksplisit karena berkas ini juga dijalankan langsung oleh `node --test`.
import type { AgentLogFacts } from "./agentEvidence.ts";
// Dua fungsi pembantu dari src/lib/formQuestions.ts: questionsToAnswer() mengambil pertanyaan yang masih menunggu jawaban
// dari fakta log, isRequiredQuestion() memeriksa apakah pertanyaan itu wajib.
import { isRequiredQuestion, questionsToAnswer } from "./formQuestions.ts";

/**
 * Satu baris tabel `extension_agent_runs` (jalan agen ekstensi) persis seperti yang dibaca frontend. Kolom ini sama dengan
 * daftar kolom pada query `.select(...)` di src/services/agentRunService.ts. `interface` TypeScript hanya deskripsi bentuk
 * data (mirip docblock `@property` pada model Laravel); tidak ada kode yang dijalankan.
 * Arti kolom penting:
 * - status: "running" = agen sedang mengisi; "awaiting_user" = agen berhenti menunggu pengguna; "finished" = selesai.
 * - outcome: hasil akhir ("success", "partial", "failed", "handoff"); null selama belum selesai.
 * - reason: kode alasan berhenti (lihat REASON_TEXT), boleh null.
 * - summary: ringkasan teks dari agen (hasil model), ditampilkan apa adanya.
 * - ask_kind: "takeover" = pengguna harus mengambil alih di tab (password, OTP, CAPTCHA); "input" = agen butuh jawaban
 *   teks dari pengguna (fakta pribadi).
 * - ask_message: pesan pertanyaan dari agen.
 * - user_replied_at: waktu pengguna menekan Lanjutkan atau mengirim jawaban; null bila belum.
 * - input_tokens, output_tokens, token_budget: pemakaian token model dan batasnya.
 * - updated_at: tanda waktu terakhir baris berubah (opsional, bertanda `?`).
 */
export interface AgentRunRow {
  id: string; // id run agen
  status: "running" | "awaiting_user" | "finished"; // tahap run: berjalan, menunggu pengguna, atau selesai
  outcome: "success" | "partial" | "failed" | "handoff" | null; // hasil akhir bila selesai (sukses, sebagian, gagal, atau dialihkan)
  reason: string | null; // kode alasan berhenti
  summary: string | null; // ringkasan dari agen
  ask_kind: "takeover" | "input" | null; // jenis permintaan agen: ambil alih tab, atau butuh jawaban teks
  ask_message: string | null; // pesan permintaan dari agen
  user_replied_at: string | null; // waktu pengguna membalas (null bila belum)
  input_tokens: number; // token masukan yang terpakai
  output_tokens: number; // token keluaran yang terpakai
  token_budget: number; // anggaran token untuk run ini
  updated_at?: string | null; // waktu pembaruan terakhir (opsional)
}

/**
 * Bentuk keluaran agentRunCardView(): semua yang dibutuhkan komponen untuk menggambar kartu.
 * - tone: warna kartu ("info" biru, "action" kuning, "success" hijau, "warning" oranye; peta kelas CSS ada di komponen).
 * - title: judul tebal dengan ikon robot.
 * - body: kalimat penjelasan di bawah judul.
 * - agentMessage: kutipan pesan dari agen (teks model) atau null.
 * - needsInput: true bila kartu harus menampilkan kolom jawaban.
 * - canContinue: true bila tombol Lanjutkan atau Kirim jawaban ditampilkan.
 * - tokenText: baris kecil pemakaian token.
 * `type X = { ... }` setara dengan interface untuk keperluan ini; pilihan gaya saja.
 */
export type AgentRunCardView = {
  tone: "info" | "action" | "success" | "warning"; // nada kartu
  title: string; // judul kartu
  body: string; // isi penjelasan kartu
  /** Pesan dari agen (teks model), ditampilkan apa adanya sebagai kutipan. */
  agentMessage: string | null;
  needsInput: boolean; // apakah kartu meminta jawaban teks
  canContinue: boolean; // apakah tombol lanjut boleh tampil
  tokenText: string; // teks pemakaian token
};

/**
 * Jeda polling: komponen AgentRunCard.tsx membaca ulang baris `extension_agent_runs` tiap 5.000 milidetik (5 detik) selama
 * jalan agen belum selesai. Pemisah angka `5_000` hanya pemanis penulisan (nilainya 5000).
 * Kalau diubah: angka lebih kecil membuat kartu lebih cepat berubah tetapi menambah query ke database; angka lebih besar
 * membuat pengguna menunggu lebih lama sebelum melihat perubahan status.
 */
export const AGENT_RUN_POLL_MS = 5_000;
/**
 * Petunjuk tetap untuk ask_kind "takeover". Isinya menegaskan batas keamanan Applify: password, kode OTP, dan CAPTCHA
 * diketik pengguna sendiri; Applify tidak pernah mengetik atau menyimpan password. Teks ini dipakai sebagai `body`
 * kartu di agentRunCardView().
 */
export const TAKEOVER_INSTRUCTION =
  "Buka tab lowongan yang sedang diisi. Ketik sendiri password, kode OTP, atau CAPTCHA di sana; Applify tidak pernah mengetik atau menyimpan password. Sesudah selesai, tekan Lanjutkan di kartu ini.";
/**
 * Petunjuk tetap untuk ask_kind "input": agen butuh fakta pribadi (misalnya status visa atau gaji) yang hanya boleh dijawab
 * pengguna. Jawaban dipakai hanya untuk lamaran yang sedang dikerjakan.
 */
export const INPUT_INSTRUCTION = "Agen butuh fakta pribadi yang hanya boleh kamu jawab. Jawabanmu dipakai untuk lamaran ini.";

/**
 * Kamus kode alasan berhenti (kolom `reason`) menjadi kalimat Indonesia untuk pengguna.
 * `Record<string, string>` = objek dengan kunci string dan nilai string (mirip array asosiatif PHP).
 * Kode datang dari backend (backend/services/agent-run.service.ts) dan ekstensi (extension/src/background/agentDriver.ts).
 * Perhatikan: angka batas di dalam kalimat (200.000 token, 60 langkah, 15 menit, dan seterusnya) diketik tangan di sini,
 * bukan dibaca dari konfigurasi. Bila batas di backend atau ekstensi diubah, teks ini harus ikut diubah manual.
 * Kode alasan yang tidak ada di kamus tidak menimbulkan galat; kartu hanya tidak menampilkan kalimat alasan.
 */
const REASON_TEXT: Record<string, string> = {
  token_budget: "Batas 200.000 token untuk lamaran ini habis.", // kalimat untuk alasan token_budget
  budget: "Batas 60 langkah atau 15 menit kerja agen tercapai.", // kalimat untuk alasan budget
  stalled: "Halaman tidak berubah walau agen sudah beberapa kali bertindak.", // kalimat untuk alasan stalled
  no_effect: "Aksi yang sama tidak berpengaruh pada halaman.", // kalimat untuk alasan no_effect
  errors: "Lima langkah berturut-turut gagal.", // kalimat untuk alasan errors
  off_site: "Tab berpindah ke situs di luar lowongan, jadi agen berhenti demi keamanan.", // kalimat untuk alasan off_site
  user_timeout: "Agen menunggu terlalu lama (15 menit) tanpa jawaban.", // kalimat untuk alasan user_timeout
  driver_limit: "Batas langkah ekstensi tercapai.", // kalimat untuk alasan driver_limit
  queue_time_limit: "Batas waktu tugas antrean (10 menit) hampir habis, jadi agen berhenti lebih dulu.", // kalimat untuk alasan queue_time_limit
  cancelled: "Jalan agen dihentikan dari ekstensi.", // kalimat untuk alasan cancelled
};

/**
 * Pemformat angka: `Math.round` membulatkan, `Math.max(0, ...)` mencegah angka negatif, `toLocaleString("id-ID")` memberi
 * pemisah ribuan titik gaya Indonesia (200000 menjadi "200.000"). Dipakai hanya oleh tokenText().
 */
const fmt = (n: number) => Math.max(0, Math.round(n)).toLocaleString("id-ID");

/**
 * Membuat baris kecil "Token terpakai X dari Y" di bawah kartu.
 * Parameter: `row` bertipe `Pick<AgentRunRow, ...>`, yaitu hanya tiga kolom yang dibutuhkan (Pick = ambil sebagian properti
 * dari sebuah tipe), jadi pemanggil tidak perlu menyiapkan seluruh baris.
 * Nilai kembali: string. Contoh: "Token terpakai 1.250 dari 200.000".
 * Langkah: jumlahkan input_tokens dan output_tokens (bila null/undefined dianggap 0 lewat `?? 0`); batas yang
 * ditampilkan adalah token_budget, dan bila kosong dipakai 200.000.
 * Kalau diubah: mengganti 200_000 di sini hanya mengubah angka cadangan tampilan, bukan batas sebenarnya yang ditegakkan
 * backend.
 */
export function tokenText(row: Pick<AgentRunRow, "input_tokens" | "output_tokens" | "token_budget">): string {
  // Pemakaian: token masukan ditambah keluaran, dibanding anggaran (bawaan 200.000); `?? 0` menjaga null.
  return `Token terpakai ${fmt((row.input_tokens ?? 0) + (row.output_tokens ?? 0))} dari ${fmt(row.token_budget ?? 200_000)}`;
}

/**
 * AgentRunFormFacts: potongan fakta log isian (tabel `application_logs`) yang relevan untuk memeriksa klaim "selesai".
 * `Pick<AgentLogFacts, "a" | "b">` mengambil hanya lima properti yang disebut dari tipe AgentLogFacts (tanda `|` di
 * antara string literal = salah satu dari beberapa nilai; di sini dipakai sebagai daftar kunci).
 */
// STATUS UAT-055: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat055ElevenLabsCard.test.ts) | E2E BELUM
/**
 * Bagian log isian Ekstensi Browser (application_logs, persetujuan yang sama) yang membantah atau membenarkan laporan
 * "selesai" dari model: kolom wajib yang masih kosong dan pertanyaan yang belum terjawab.
 */
export type AgentRunFormFacts = Pick<AgentLogFacts, "log_status" | "remaining_required" | "questions" | "channel" | "logged_at">;

/**
 * [FORM_LOG_MAX_AGE_BEFORE_RUN_MS]
 * Toleransi 2 menit (2 * 60 * 1000 milidetik) untuk menilai apakah sebuah log isian "milik" jalan agen yang sedang
 * ditampilkan. Dipakai oleh formLogCoversRun().
 * Kalau diubah: bila terlalu kecil, log yang sah (ditulis sedikit sebelum jalan agen ditandai selesai) dianggap tidak
 * berlaku dan kartu bisa menayangkan "Agen selesai" padahal ada kolom kosong. Bila terlalu besar, log dari percobaan
 * lama bisa salah dikaitkan dengan jalan ini.
 */
/** Log isian yang lebih lama daripada jalan agen sebanyak ini bukan bukti tentang jalan itu (log ditulis beberapa detik sesudah jalan selesai). */
const FORM_LOG_MAX_AGE_BEFORE_RUN_MS = 2 * 60 * 1000;

/**
 * Pembersih label: nilai bertipe apa pun (`unknown`) dijadikan string rapi. Bukan string menjadi "" (kosong), string asli
 * dipangkas spasi di tepinya (`.trim()`). `unknown` = tipe paling aman di TypeScript: wajib diperiksa dulu sebelum dipakai.
 */
const cleanLabel = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/**
 * [formGapLabels]
 * Mengumpulkan label kolom wajib yang masih kosong menurut log isian ekstensi.
 * Parameter: `facts` fakta log (boleh null/undefined).
 * Nilai kembali: array label tanpa duplikat; array kosong berarti tidak ada celah.
 * Langkah:
 * 1. Tidak ada fakta, atau kanalnya bukan "extension": kembalikan [] (kartu ini hanya untuk jalur ekstensi).
 * 2. Status log "success" atau "submit_unverified": kembalikan [] (percobaan sudah terkirim, tidak ada yang perlu diisi).
 * 3. Kumpulkan label dari `remaining_required` (kolom wajib yang belum terisi menurut ekstensi).
 * 4. Tambahkan label pertanyaan wajib yang belum terjawab (questionsToAnswer lalu isRequiredQuestion). Pertanyaan
 *    opsional tidak dihitung.
 * Kasus tepi: label kosong dibuang, label kembar hanya dimasukkan sekali (`out.includes(t)`).
 * Kalau diubah: bila langkah 2 dihapus, lamaran yang sudah sukses bisa salah dicap "belum selesai".
 */
/**
 * Label kolom wajib yang masih kosong menurut log isian ekstensi: `remaining_required` dan pertanyaan wajib yang belum
 * terjawab (opsional tidak dihitung). Kosong bila log bukan dari ekstensi atau percobaan itu sudah terkirim.
 */
export function formGapLabels(facts: AgentRunFormFacts | null | undefined): string[] {
  // Hanya log dari ekstensi yang dibaca; selain itu tidak ada celah formulir.
  if (!facts || facts.channel !== "extension") return [];
  // Log sudah terkirim atau belum terkonfirmasi: tidak ada celah.
  if (facts.log_status === "success" || facts.log_status === "submit_unverified") return [];
  // Wadah label.
  const out: string[] = [];
  // Fungsi kecil `add`: tambah label bila belum ada.
  const add = (v: unknown) => {
    // Rapikan label.
    const t = cleanLabel(v);
    // Tambah bila tidak kosong dan belum ada di daftar.
    if (t && !out.includes(t)) out.push(t);
  };
  // Tambahkan isian wajib yang tersisa dari log.
  for (const l of facts.remaining_required ?? []) add(l);
  // Tambahkan pertanyaan wajib yang belum dijawab.
  for (const q of questionsToAnswer(facts)) if (isRequiredQuestion(q)) add(q.label);
  // Kembalikan daftar label.
  return out;
}

/**
 * [formLogCoversRun]
 * Memutuskan apakah log isian layak dipakai sebagai bukti untuk jalan agen ini.
 * Aturan: log dianggap relevan bila waktu log (`logged_at`) tidak lebih tua dari `updated_at` jalan agen dikurangi 2 menit.
 * Log ditulis beberapa detik SESUDAH jalan selesai, jadi log yang jauh lebih lama berasal dari percobaan sebelumnya.
 * Kasus tepi: salah satu tanda waktu tidak terbaca (`Date.parse` menghasilkan NaN, dicek dengan `Number.isFinite`): fungsi
 * mengembalikan true. Alasannya tertulis di komentar lama: lebih aman memakai log daripada mengklaim formulir lengkap.
 */
/** Log isian dipakai bila tidak jelas lebih lama daripada jalan agen ini. Waktu yang tidak terbaca: dipakai (lebih aman daripada mengklaim lengkap). */
function formLogCoversRun(facts: AgentRunFormFacts, run: AgentRunRow): boolean {
  // `Date.parse` mengubah teks tanggal ISO menjadi angka milidetik sejak 1 Januari 1970. Teks kosong atau tidak valid
  // menghasilkan NaN (bukan angka). `?? ""` menjaga agar null tidak dikirim ke Date.parse.
  const logged = Date.parse(facts.logged_at ?? "");
  // Waktu run (updated_at) dalam milidetik.
  const ran = Date.parse(run.updated_at ?? "");
  // Salah satu waktu tidak valid: anggap log berlaku (true).
  if (!Number.isFinite(logged) || !Number.isFinite(ran)) return true;
  // Log berlaku bila tidak lebih tua dari 2 menit sebelum run.
  return logged >= ran - FORM_LOG_MAX_AGE_BEFORE_RUN_MS;
}

/**
 * Fungsi utama berkas ini: memilih judul, isi, nada, dan tombol kartu dari status dan hasil jalan agen.
 * Parameter:
 * - row: baris `extension_agent_runs` terbaru (atau null/undefined bila belum ada jalan agen).
 * - formFacts: fakta log isian ekstensi (opsional). Dipakai hanya pada cabang outcome "success".
 * Nilai kembali: AgentRunCardView, atau null (artinya "jangan tampilkan kartu").
 * Percabangan, urut dari atas:
 * 1. row kosong: null.
 * 2. status "awaiting_user" (agen berhenti menunggu pengguna). Sub-cabang menurut ask_kind:
 *    a. "input": agen bertanya. Kartu nada "action", ada kolom jawaban dan tombol selama user_replied_at masih kosong.
 *    b. selain itu (takeover): pengguna mengambil alih di tab lowongan. Tidak ada kolom jawaban, hanya tombol Lanjutkan.
 *    Bila user_replied_at sudah terisi, judul berubah menjadi "melanjutkan" dan tombol hilang.
 * 3. status "running": nada "info", tidak ada tombol. Teksnya menegaskan agen tidak menekan tombol kirim akhir.
 * 4. status "finished" dan outcome "success": periksa celah isian dari log (formGapLabels). Bila ada celah, nada "warning"
 *    dan teks model "selesai" TIDAK ditampilkan; bila tidak, nada "success" dan ringkasan agen ditampilkan.
 * 5. Semua sisanya (partial, failed, handoff, atau outcome kosong): nada "warning", dengan kalimat alasan dari REASON_TEXT.
 * Efek samping: tidak ada (fungsi murni). Tidak membaca jam, tidak menulis database.
 * Kalau diubah: mengubah urutan cabang 2 dan 3 bisa membuat kartu "menunggu jawabanmu" tampil sebagai "sedang mengisi".
 * Menghapus cabang 4 mengembalikan bug UAT-055: kartu hijau "selesai" padahal kolom wajib masih kosong.
 */
export function agentRunCardView(row: AgentRunRow | null | undefined, formFacts?: AgentRunFormFacts | null): AgentRunCardView | null {
  // Tanpa baris run: tidak ada kartu (null).
  if (!row) return null;
  // Teks pemakaian token untuk semua cabang.
  const tokens = tokenText(row);
  // Agen menunggu pengguna:
  if (row.status === "awaiting_user") {
    // Boolean(...) mengubah string tanggal (atau null) menjadi true/false: ada tanggal = pengguna sudah membalas.
    const replied = Boolean(row.user_replied_at);
    // Agen butuh jawaban teks (input):
    if (row.ask_kind === "input") {
      return {
        tone: "action", // nada aksi: pengguna perlu bertindak
        title: replied ? "Jawaban terkirim, agen melanjutkan" : "Agen butuh jawabanmu", // judul kartu
        body: INPUT_INSTRUCTION, // isi penjelasan kartu
        agentMessage: row.ask_message, // pesan dari agen (bila ada)
        needsInput: !replied, // apakah kartu meminta jawaban teks dari pengguna
        canContinue: !replied, // apakah tombol lanjut boleh tampil
        tokenText: tokens, // teks pemakaian token
      };
    }
    // Selain input: pengambilalihan tab oleh pengguna (takeover).
    return {
      tone: "action", // nada aksi: pengguna perlu bertindak
      title: replied ? "Agen melanjutkan di tab lowongan" : "Agen menunggu kamu di tab lowongan", // judul kartu
      body: TAKEOVER_INSTRUCTION, // isi penjelasan kartu
      agentMessage: row.ask_message, // pesan dari agen (bila ada)
      needsInput: false, // apakah kartu meminta jawaban teks dari pengguna
      canContinue: !replied, // apakah tombol lanjut boleh tampil
      tokenText: tokens, // teks pemakaian token
    };
  }
  // Agen masih berjalan:
  if (row.status === "running") {
    return { tone: "info", title: "Agen sedang melengkapi formulir", body: "Biarkan tab lowongan terbuka. Agen tidak menekan tombol kirim akhir.", agentMessage: null, needsInput: false, canContinue: false, tokenText: tokens }; // kartu info: agen sedang melengkapi formulir
  }
  // Pada titik ini status pasti "finished" (cabang awaiting_user dan running sudah kembali lebih dulu), jadi `outcome`
  // sudah bermakna.
  if (row.outcome === "success") {
    // Laporan "selesai" adalah klaim model. Pemeriksaan isian ekstensi (log yang sama) bisa menemukan kolom wajib yang
    // masih kosong, misalnya pilihan yang tidak ada di halaman (UAT-055, ElevenLabs Location). Log mengalahkan klaim, dan
    // teks model yang menyebut "sudah lengkap" tidak ditampilkan di samping kenyataan sebaliknya.
    // `a && b ? x : y` dibaca: bila formFacts ada DAN log itu relevan untuk jalan ini, hitung celahnya; kalau tidak, [].
    const gaps = formFacts && formLogCoversRun(formFacts, row) ? formGapLabels(formFacts) : [];
    // Ada isian wajib kosong walau agen menandai selesai:
    if (gaps.length > 0) {
      // Tampilkan paling banyak 3 label (slice(0, 3) = ambil indeks 0..2) dipisah "; ". Sisanya diringkas sebagai
      // "dan N isian lain" pada baris berikutnya supaya kartu tidak kepanjangan.
      const shown = gaps.slice(0, 3).join("; ");
      // Sisa yang tidak ditampilkan diringkas "dan N isian lain".
      const more = gaps.length > 3 ? `; dan ${gaps.length - 3} isian lain` : "";
      return {
        tone: "warning", // nada peringatan
        title: "Agen belum selesai melengkapi formulir", // judul kartu
        body: `Agen menandai formulir selesai, tetapi pemeriksaan isian masih menemukan kolom wajib yang kosong: ${shown}${more}. Lamaran belum terkirim. Lengkapi isian itu lewat kartu ini atau langsung di tab lowongan.`, // isi penjelasan kartu
        agentMessage: null, // pesan dari agen (bila ada)
        needsInput: false, // apakah kartu meminta jawaban teks dari pengguna
        canContinue: false, // apakah tombol lanjut boleh tampil
        tokenText: tokens, // teks pemakaian token
      };
    }
    return {
      tone: "success", // nada sukses
      title: "Agen selesai melengkapi formulir", // judul kartu
      body: "Periksa isian di tab lowongan. Pengiriman tetap menunggu persetujuanmu.", // isi penjelasan kartu
      agentMessage: row.summary, // pesan dari agen (bila ada)
      needsInput: false, // apakah kartu meminta jawaban teks dari pengguna
      canContinue: false, // apakah tombol lanjut boleh tampil
      tokenText: tokens, // teks pemakaian token
    };
  }
  // `(row.reason && REASON_TEXT[row.reason]) || null`: bila reason null/kosong atau kodenya tidak dikenal, hasilnya
  // null dan kalimat alasan dilewati (lihat template `${why ? ... : ""}` pada body di bawah).
  const why = (row.reason && REASON_TEXT[row.reason]) || null;
  return {
    tone: "warning", // nada peringatan
    title: row.outcome === "partial" ? "Agen berhenti sebelum formulir lengkap" : "Agen berhenti", // judul kartu
    body: `${why ? `${why} ` : ""}Lengkapi sisanya sendiri di tab lowongan, atau jalankan ulang dari kartu ini.`, // isi penjelasan kartu
    agentMessage: row.summary, // pesan dari agen (bila ada)
    needsInput: false, // apakah kartu meminta jawaban teks dari pengguna
    canContinue: false, // apakah tombol lanjut boleh tampil
    tokenText: tokens, // teks pemakaian token
  };
}

/**
 * [shouldPollAgentRun]
 * Apakah komponen perlu terus mengecek baris jalan agen ke database.
 * Parameter: row (boleh null/undefined).
 * Nilai kembali: true bila ada baris dan statusnya BUKAN "finished" (yaitu "running" atau "awaiting_user").
 * Dipakai di useEffect pada src/components/AgentRunCard.tsx untuk memutuskan apakah `setTimeout` berikutnya dijadwalkan.
 * Kalau diubah: mengembalikan true terus-menerus membuat halaman /approvals memanggil database tanpa henti; false terlalu
 * cepat membuat kartu membeku di status lama sampai halaman dimuat ulang.
 */
/** Jalan yang masih aktif perlu dipantau berkala. */
export function shouldPollAgentRun(row: AgentRunRow | null | undefined): boolean {
  // Polling hanya selama run belum selesai.
  return Boolean(row && row.status !== "finished");
}

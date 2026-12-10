// Pembuat data uji untuk tes e2e: baris approval, antrean, log agen, lowongan, dan lamaran palsu yang bentuknya sama dengan yang dibaca aplikasi.
// Dipakai oleh tests/e2e/helpers/mockBackend.ts dan spec e2e. Padanan Laravel: model factory (Factory::definition + state) untuk seeding data uji.
/**
 * Pembuat data uji. Bentuk barisnya mengikuti yang dibaca aplikasi dari backend dan Supabase, dan log agen
 * mengikuti yang ditulis worker (worker/src/handlers/apply.ts: log(...) dan announceAwaiting).
 */
type Row = Record<string, any>;  // tipe baris longgar: objek dengan kunci bebas

const MIN = 60_000;  // satu menit dalam milidetik
export const isoIn = (ms: number): string => new Date(Date.now() + ms).toISOString();  // waktu ISO di masa depan
export const isoAgo = (ms: number): string => new Date(Date.now() - ms).toISOString();  // waktu ISO di masa lalu

export function approval(id: string, over: Row = {}): Row {  // persetujuan pending dengan nilai bawaan, bisa ditimpa lewat over
  return {  // mulai objek baris
    id,  // id persetujuan
    user_id: undefined,
    job_id: `job-${id}`,  // id lowongan turunan
    application_id: `app-${id}`,  // id lamaran turunan
    job_title: `Frontend Engineer ${id}`,
    company: `PT Contoh ${id}`,
    platform: "linkedin",  // perusahaan contoh
    status: "pending",  // status pending
    cover_letter: `Yth. tim rekrutmen ${id}, saya tertarik pada posisi ini.`,  // surat lamaran contoh
    answers: [],  // tanpa jawaban formulir
    created_at: isoAgo(5 * MIN),  // dibuat 5 menit lalu
    expires_at: isoIn(55 * MIN),  // berlaku 55 menit lagi
    ...over,  // timpa nilai bawaan
  };
}

/** Persetujuan yang sudah disetujui. Tetap di tab Menunggu sampai ada log success; kartu status agen tampil di sana. */
export function approvedApproval(id: string, over: Row = {}): Row {  // versi approved dari persetujuan
  return approval(id, { status: "approved", reviewed_at: isoAgo(2 * MIN), ...over });  // status approved dan waktu tinjau
}

export function queueRow(queueJobId: string, approvalId: string, status: string, over: Row = {}): Row {  // baris antrean tugas agen
  return {  // baris antrean
    id: queueJobId,
    job_type: "apply",  // jenis tugas apply
    status,  // status antrean dari parameter
    error_message: null,
    created_at: isoAgo(3 * MIN),  // dibuat 3 menit lalu
    payload: { approval_request_id: approvalId, job_id: `job-${approvalId}` },  // payload: id persetujuan dan lowongan
    ...over,
  };
}

/** Baris application_logs milik tugas apply (action "apply"). `details` ditambah queue_job_id dan approval_request_id. */
export function applyLog(queueJobId: string, approvalId: string, status: string, details: Row = {}, over: Row = {}): Row {  // Baris application_logs milik tugas apply (aksi apply); details ditambah queue_job_id dan id persetujuan.
  return {  // baris log
    action: "apply",
    status,  // status log dari parameter
    job_id: `job-${approvalId}`,  // id lowongan turunan
    created_at: isoAgo(1 * MIN),  // dibuat 1 menit lalu
    details: { queue_job_id: queueJobId, approval_request_id: approvalId, ...details },  // details gabungan
    ...over,
  };
}

/** Log "awaiting_code": agen sudah menekan kirim dan menunggu kode dari email (announceAwaiting di worker). */
export function awaitingCodeLog(queueJobId: string, approvalId: string, over: Row = {}): Row {  // log menunggu kode
  return applyLog(queueJobId, approvalId, "awaiting_code", {  // batas waktu menunggu 10 menit
    awaiting_until: isoIn(10 * MIN),  // panjang kode 6
    code_length: 6,  // kirim sudah diklik
    submit_clicked: true,
    code_attempt: 1,
    previous_code_rejected: false,
    ...over,
  });
}

export const QUESTIONS = [  // tiga pertanyaan formulir contoh (dua wajib, satu persetujuan)
  { key: "why do you want to work here", label: "Why do you want to work here? (required)", kind: "textarea" },
  { key: "are you authorized to work in indonesia", label: "Are you authorized to work in Indonesia?", kind: "select", options: ["Yes", "No"] },
  { key: "i agree to the privacy policy", label: "I agree to the privacy policy", kind: "check" },
];

/** Log "ready": agen mengisi sebagian formulir lalu berhenti karena pertanyaan wajib yang tidak bisa dijawabnya. */
export function questionsLog(queueJobId: string, approvalId: string, over: Row = {}): Row {  // log dengan pertanyaan
  return applyLog(queueJobId, approvalId, "ready", {
    reason: null,
    submit_blocked: "required_remaining",  // kirim diblokir karena wajib tersisa
    fields_filled: 5,  // lima isian terisi
    remaining_required: QUESTIONS.map((q) => q.label),  // label wajib tersisa
    questions: QUESTIONS,  // daftar pertanyaan
    questions_pending: QUESTIONS.length,  // jumlah pertanyaan tertunda
    ...over,
  });
}

/**
 * Log Ekstensi Browser (reportExtensionRun di backend/services/extension-runner.ts): action "apply", `details.channel`
 * "extension", `details.run_id`, dan `details.approval_request_id`. TIDAK ada `queue_job_id`: ekstensi tidak memakai
 * antrean worker.
 */
export function extensionLog(approvalId: string, status: string, details: Row = {}, over: Row = {}): Row {  // log ekstensi
  return {
    action: "apply",
    status,  // status dari parameter
    job_id: `job-${approvalId}`,
    created_at: isoAgo(1 * MIN),  // dibuat 1 menit lalu
    details: { channel: "extension", run_id: `run-${approvalId}`, approval_request_id: approvalId, ...details },  // details kanal ekstensi
    ...over,
  };
}

/** Pertanyaan dari ekstensi: satu wajib, satu opsional, satu kolom rahasia yang harus diisi sendiri. */
export const EXTENSION_QUESTIONS = [
  { key: "why do you want to work here", label: "Why do you want to work here?", kind: "textarea", required: true },
  { key: "linkedin profile", label: "LinkedIn profile", kind: "text", required: false },
  { key: "account password", label: "Account password", kind: "secret_skip", required: true },
];

/** Log ekstensi "ready" dengan pertanyaan dan berkas terpasang (CV dan surat lamaran; nilai berupa true, tanpa nama atau jalur). */
export function extensionQuestionsLog(approvalId: string, over: Row = {}, logOver: Row = {}): Row {  // log ekstensi ready
  return extensionLog(
    approvalId,
    "ready",
    {
      reason: null,  // tanpa alasan
      fields_filled: 4,  // empat isian terisi
      remaining_required: [EXTENSION_QUESTIONS[0].label],  // satu wajib tersisa
      questions: EXTENSION_QUESTIONS,  // pertanyaan ekstensi
      questions_pending: EXTENSION_QUESTIONS.length,  // jumlah pertanyaan tertunda
      filled_fields: [{ label: "Nama lengkap", kind: "text", value: "Penguji Applify" }],
      documents_attached: { resume: true, cover_letter: true, transcript: false, portfolio: false },  // berkas CV dan surat terpasang
      ...over,
    },
    logOver,
  );
}

/** Log "ready" tanpa pertanyaan: agen berhenti sebelum tombol kirim. `blocked` = details.submit_blocked. */
export function stoppedLog(queueJobId: string, approvalId: string, blocked: string | null, over: Row = {}, logOver: Row = {}): Row {
  return applyLog(queueJobId, approvalId, "ready", {  // log berhenti
    reason: null,
    submit_blocked: blocked,  // penyebab kirim diblokir
    fields_filled: 7,  // tujuh isian terisi
    remaining_required: blocked === "required_remaining" ? ["Nomor telepon"] : [],  // wajib tersisa hanya bila alasan itu
    filled_fields: [{ label: "Nama lengkap", kind: "text", value: "Penguji Applify" }],
    ...over,
  }, logOver);
}

export function jobRow(jobId: string, over: Row = {}): Row {  // baris lowongan palsu
  return {
    id: jobId,  // id lowongan
    title: `Lowongan ${jobId}`,  // judul bawaan
    company: `PT ${jobId}`,  // perusahaan bawaan
    platform_source: "linkedin",  // sumber LinkedIn
    description: "Deskripsi lowongan contoh.",  // deskripsi bawaan
    external_url: `https://jobs.example.test/${jobId}`,  // alamat contoh
    ...over,
  };
}

/** ai_applications dengan lowongan tertanam, seperti hasil select("*, jobs(*)"). */
export function applicationRow(id: string, jobId: string, over: Row = {}): Row {  // baris lamaran
  return {
    id,  // id lamaran
    job_id: jobId,  // id lowongan
    status: "ready",  // status ready
    cover_letter: "Surat lamaran contoh.",  // surat contoh
    tailored_skills: [],  // tanpa skill sesuaian
    follow_up_sent: false,  // follow up belum
    submitted_at: null,  // belum terkirim
    // Lebih lama daripada log percobaan agen: attemptForApplication hanya menghitung percobaan sesudah lamaran dibuat.
    created_at: isoAgo(60 * MIN),  // dibuat 60 menit lalu, lebih lama dari log percobaan
    updated_at: isoAgo(60 * MIN),  // diperbarui 60 menit lalu
    jobs: jobRow(jobId, { title: `Backend Engineer ${id}`, company: `PT Contoh ${id}` }),  // lowongan tertanam
    ...over,  // timpa nilai bawaan
  };
}

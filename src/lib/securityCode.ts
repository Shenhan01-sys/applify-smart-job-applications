// BEKU sejak 2026-12-02 (fitur security-code): sudah lolos uji. Jangan ubah kecuali tugas menyebut file ini.
// Tes penjaga: tests/securityCode.test.ts, tests/e2e/approvals.spec.ts. Daftar beku: project/tests-registry.json bagian "frozen"; buka sementara lewat project/frozen-unlock.txt.
/**
 * ============================================================================================================
 * securityCode.ts  (src/lib/securityCode.ts)   [berstatus BEKU, lihat dua baris penanda di atas]
 * ============================================================================================================
 *
 * PERAN FILE
 * Semua logika murni untuk fitur "Masukkan kode keamanan": sebagian situs lowongan (contoh: Greenhouse) mengirim kode sekali
 * pakai ke email pelamar SESUDAH tombol kirim ditekan. Agen (worker) lalu menunggu sampai 10 menit sambil membiarkan formulir
 * terbuka. File ini mengurus: merapikan dan memeriksa kode yang diketik pengguna, memutuskan apakah agen sedang menunggu kode
 * (dari baris status agen), menghitung hitung mundur "mm:ss", menentukan seberapa sering status dimuat ulang (polling),
 * dan menerjemahkan kode galat backend menjadi kalimat Indonesia. Juga menyimpan semua teks tampilan fitur ini.
 *
 * POSISI DI ALUR APPLIFY
 * Worker mengisi formulir -> situs minta kode -> worker menulis log percobaan "awaiting_code" -> halaman /approvals membaca status
 * itu -> komponen src/components/AgentSecurityCode.tsx menampilkan kolom kode -> pengguna mengetik kode -> frontend
 * mengirim POST /api/agent/security-code ke backend -> backend meneruskan ke worker -> worker mengetikkannya di formulir lalu kirim.
 * Pemakai file ini: AgentSecurityCode.tsx (validasi, teks, hitung mundur), src/routes/approvals.tsx (pollIntervalMs),
 * src/lib/approvalsRefresh.ts (AGENT_POLL_MS, CODE_POLL_MS), src/lib/approvalTabs.ts, agentApplyStatus.ts, outcomeActions.ts,
 * needsCheck.ts, dashboardUrgent.ts, manualSubmit.ts (awaitingCodeState dan isCodeTimeout untuk menentukan kartu dan tab).
 * Tes: tests/securityCode.test.ts dan tests/e2e/approvals.spec.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Mirip layar verifikasi OTP/2FA (Laravel Fortify atau Breeze): pengguna mengetik kode enam digit. Bedanya, di Laravel server
 * sendiri yang memverifikasi kode; di Applify kodenya hanya diteruskan ke agen yang menunggu di portal pihak ketiga. Polling
 * status tiap beberapa detik setara `wire:poll.5s` di Livewire atau `setInterval` + `fetch` di JavaScript biasa.
 *
 * DAFTAR ISI
 * - Konstanta batas dan polling : CODE_MIN_LENGTH, CODE_MAX_LENGTH, MAX_CODES_PER_ATTEMPT, MAX_WAIT_SECONDS, AGENT_POLL_MS, CODE_POLL_MS.
 * - Konstanta teks              : SECURITY_CODE_* , CODE_RERUN_* , CODE_*_MESSAGE.
 * - normaliseCode(raw)          : buang spasi dan tanda hubung dari kode.
 * - validCodeLength(v)          : panjang kode dari worker bila masuk akal.
 * - CodeCheck, validateCode(...): hasil dan pemeriksaan kode.
 * - codePlaceholder(len)        : teks contoh di kolom kode.
 * - AwaitingCodeRow/State       : bentuk baris status agen dan hasil keputusan menunggu.
 * - awaitingCodeState(row, now) : apakah agen sedang menunggu kode, sisa detik, panjang kode.
 * - isCodeTimeout(row)          : percobaan berakhir tanpa kode yang diterima.
 * - pollIntervalMs(rows, now)   : jeda muat ulang status agen.
 * - formatCountdown(sec)        : detik menjadi "mm:ss".
 * - codeAccepted(res)           : jawaban 202 berarti kode diteruskan.
 * - securityCodeErrorMessage(status, error) dan describeSecurityCodeError(err) : galat -> pesan.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kenapa huruf besar dan kecil pada kode dibiarkan apa adanya?
 * J: Kode dari beberapa situs bisa membedakan huruf besar dan kecil. Yang dibuang hanya pemisah (spasi dan tanda hubung)
 *    karena sering ikut tersalin dari email, mis. "AB12-CD34" menjadi "AB12CD34".
 * T: Kenapa status dimuat ulang tiap 5 detik saat menunggu kode, tetapi 15 detik biasanya?
 * J: Saat agen menunggu, pengguna perlu respons cepat dan hitung mundur harus tepat; di kondisi biasa 15 detik cukup dan
 *    lebih hemat permintaan ke server.
 * T: Mengapa log "awaiting_code" lama tidak boleh memunculkan kolom kode?
 * J: Bisa tersisa dari percobaan sebelumnya. awaitingCodeState hanya menganggap agen menunggu bila log terbaru awaiting_code,
 *    batas waktunya belum lewat, dan tugas antreannya masih "processing" (atau status antrean belum diketahui).
 * T: Apakah kode disimpan atau dibaca AI?
 * J: Menurut teks fitur dan komentar lama: tidak. Kode hanya diteruskan ke agen dan dihapus setelah dipakai. Modul ini hanya
 *    merapikan dan memeriksa, tidak menyimpannya.
 */

/**
 * Kode keamanan dari email ("Masukkan kode keamanan").
 *
 * Sebagian formulir lowongan (Greenhouse) mengirim kode sekali pakai ke email pelamar sesudah tombol kirim
 * ditekan. Worker lalu membiarkan formulir terbuka sampai 10 menit dan menulis log percobaan (action "apply")
 * berstatus "awaiting_code" dengan details.awaiting_until (ISO) dan details.code_length. Pengguna mengetik
 * kode di halaman Persetujuan; aplikasi meneruskannya ke POST /api/agent/security-code { queue_job_id, code }.
 * Bila tidak ada kode sampai waktunya habis, worker menulis log "ready" dengan details.reason "code_timeout".
 *
 * Fungsi murni tanpa impor, supaya bisa dites dengan `node --test`. Kode tidak pernah dicatat, disimpan, atau
 * dikirim ke tempat lain selain badan permintaan itu: modul ini hanya merapikan dan memeriksanya.
 */

// Panjang kode yang diterima: 4 sampai 12 karakter (huruf atau angka). Dipakai validateCode dan validCodeLength.
// Kalau diubah: kode situs yang lebih panjang dari CODE_MAX_LENGTH akan ditolak sebelum sampai ke agen; menaikkan batas ini
// juga memperlonggar validasi dan validCodeLength.
export const CODE_MIN_LENGTH = 4;
export const CODE_MAX_LENGTH = 12; // panjang kode maksimum 12
/** Batas kode per percobaan di backend; dipakai pada teks galat 429. */
export const MAX_CODES_PER_ATTEMPT = 3;
// MAX_WAIT_SECONDS: 15 * 60 = 900 detik. Worker menunggu 10 menit, jadi 15 menit adalah pagar pengaman. Bila tanggal
// awaiting_until dari data lebih jauh dari ini (data rusak), hitung mundur dipotong ke 15 menit (lihat Math.min di awaitingCodeState).
/** Batas hitung mundur yang ditampilkan: worker menunggu paling lama 10 menit, tanggal yang jauh lebih jauh tidak dipercaya. */
export const MAX_WAIT_SECONDS = 15 * 60;

// Angka `15_000` memakai pemisah garis bawah hanya demi keterbacaan (= 15000 milidetik). Dibaca oleh pollIntervalMs dan
// src/lib/approvalsRefresh.ts. Kalau diubah: AGENT_POLL_MS lebih kecil memperbanyak permintaan ke backend; CODE_POLL_MS
// lebih besar membuat kolom kode terlambat muncul atau hilang.
/** Muat ulang status agen: 15 detik biasanya, 5 detik selama agen menunggu kode. */
export const AGENT_POLL_MS = 15_000;
export const CODE_POLL_MS = 5_000; // jarak polling saat kode sedang ditunggu: 5 detik

// Teks tampilan fitur kode keamanan, dikumpulkan di satu tempat supaya komponen AgentSecurityCode.tsx tidak berisi kalimat
// panjang dan supaya tes bisa memeriksa isinya. Mengubah teks tidak mengubah perilaku.

export const SECURITY_CODE_HEADING = "Masukkan kode keamanan"; // judul panel
// Kalimat pengantar panel kode.
export const SECURITY_CODE_INTRO =
  "Cek kotak masuk email yang kamu pakai di Applify (juga folder Spam). Kode hanya diteruskan ke agen untuk lamaran ini, tidak dibaca AI, dan dihapus setelah dipakai."; // isi: cek email; kode hanya diteruskan ke agen
export const SECURITY_CODE_LABEL = "Kode dari email"; // label kolom kode
export const SECURITY_CODE_SEND_LABEL = "Kirim kode ke agen"; // label tombol kirim
export const SECURITY_CODE_SENDING_LABEL = "Mengirim kode..."; // label saat mengirim
export const SECURITY_CODE_FORWARDED_TEXT = "Kode diteruskan. Agen sedang mengirim lamaran."; // teks setelah kode diteruskan
// Teks bila waktu menunggu kode habis.
export const SECURITY_CODE_EXPIRED_TEXT =
  "Waktu menunggu kode habis. Statusnya diperbarui sebentar lagi, lalu kamu bisa menjalankan agen lagi untuk meminta kode baru."; // isi teks
export const CODE_RERUN_LABEL = "Jalankan agen lagi"; // label tombol jalankan agen lagi
export const CODE_RERUN_BUSY_LABEL = "Menjalankan agen..."; // label saat agen dijalankan
export const CODE_RERUN_STARTED_TEXT = "Agen berjalan lagi. Situs lowongan akan mengirim kode baru ke emailmu."; // teks setelah agen berjalan lagi

// Pesan galat validasi kode. CODE_RANGE_MESSAGE memakai template literal sehingga angka 4 dan 12 ikut berubah bila
// CODE_MIN_LENGTH atau CODE_MAX_LENGTH diubah.
export const CODE_EMPTY_MESSAGE = "Masukkan kode dari emailmu.";
export const CODE_CHARS_MESSAGE = "Kode hanya berisi huruf dan angka."; // pesan: kode hanya huruf dan angka
export const CODE_RANGE_MESSAGE = `Kode harus ${CODE_MIN_LENGTH} sampai ${CODE_MAX_LENGTH} huruf atau angka.`; // pesan: panjang kode di luar rentang

// Spasi (termasuk spasi tanpa putus dan spasi lebar nol dari salinan email) dan tanda hubung/strip bermacam
// bentuk: "ab12 cd34" dan "AB12-CD34" dihitung sebagai satu kode.
// SEPARATORS: regex (pola teks) yang cocok dengan SATU ATAU LEBIH karakter pemisah berturut-turut. Isi kurung siku [...]:
//   \s              = semua spasi putih (spasi, tab, baris baru, spasi tanpa putus U+00A0, dst.)
//   U+200B sampai U+200D = spasi lebar nol (zero width space, non-joiner, joiner) yang sering ikut tersalin dari email
//   U+2060, U+FEFF   = word joiner dan zero width no-break space, juga tak terlihat
//   \-              = tanda hubung biasa "-"
//   U+2010 sampai U+2015 = berbagai bentuk tanda hubung dan strip (hyphen, non-breaking hyphen, figure dash, en dash, em dash, bar)
//   U+2212           = tanda minus matematika
//   +                = satu atau lebih berturut-turut;  flag g (global) = ganti SEMUA kemunculan, bukan hanya yang pertama.
// Karakter tak terlihat itu ada di dalam kode regex di bawah; jangan disalin ulang secara manual karena mudah hilang.
const SEPARATORS = /[\s​-‍⁠﻿\-‐-―−]+/g;

/**
 * normaliseCode: merapikan kode yang diketik atau ditempel pengguna.
 *
 * Parameter: raw bertipe `unknown` (nilai kolom isian; belum tentu teks). Nilai kembali: string kode tanpa pemisah, atau ""
 * bila masukan bukan teks. Langkah kerja: bila teks, `replace(SEPARATORS, "")` membuang semua spasi dan tanda hubung
 * (termasuk yang tak terlihat); selain itu "". Huruf besar dan kecil TIDAK diubah. Efek samping: tidak ada.
 * Kalau diubah: menambahkan `.toUpperCase()` akan merusak kode situs yang peka huruf besar kecil.
 */
/** Kode seperti diketik: spasi dan tanda hubung dibuang, huruf besar kecil dibiarkan (kode bisa membedakannya). */
export function normaliseCode(raw: unknown): string {
  // Buang spasi, tanda hubung, dan karakter tak terlihat; bukan teks menjadi string kosong.
  return typeof raw === "string" ? raw.replace(SEPARATORS, "") : "";
}

/**
 * validCodeLength: menyaring panjang kode yang dilaporkan worker (details.code_length).
 * Parameter: value bertipe unknown. Nilai kembali: angka itu sendiri bila bilangan bulat dalam rentang 4 sampai 12, selain itu
 * null (artinya "panjang tidak diketahui"; pemanggil lalu hanya memeriksa rentang). Efek samping: tidak ada.
 * Kalau diubah: bila Number.isInteger dilepas, panjang pecahan (mis. 6.5) ikut diterima dan validateCode membandingkan
 * dengan angka yang mustahil.
 */
/** Panjang kode dari worker bila masuk akal (bilangan bulat 4 sampai 12), selain itu null (tidak diketahui). */
export function validCodeLength(value: unknown): number | null {
  // Hanya bilangan bulat dalam rentang panjang yang sah; selain itu null.
  return typeof value === "number" && Number.isInteger(value) && value >= CODE_MIN_LENGTH && value <= CODE_MAX_LENGTH ? value : null;
}

/**
 * CodeCheck: hasil pemeriksaan kode. `ok` true bila kode boleh dikirim; `code` = kode yang sudah dirapikan (dipakai
 * sebagai isi permintaan); `message` = pesan untuk pengguna bila gagal (kosong bila lolos).
 */
export interface CodeCheck {
  ok: boolean; // kode lolos pemeriksaan
  /** Kode yang sudah dirapikan (normaliseCode); dipakai sebagai isi permintaan bila ok. */
  code: string;
  /** Pesan untuk pengguna bila tidak ok; kosong bila ok. */
  message: string;
}

/**
 * validateCode: memeriksa kode sebelum dikirim ke agen.
 *
 * Parameter: raw = isi kolom (unknown); length = panjang kode yang diketahui dari worker (opsional, boleh null).
 * Nilai kembali: CodeCheck (`ok`, `code`, `message`).
 * Langkah kerja (berhenti di pemeriksaan pertama yang gagal)
 * 1. Rapikan dengan normaliseCode. Kosong -> CODE_EMPTY_MESSAGE.
 * 2. Harus hanya huruf dan angka: regex /^[A-Za-z0-9]+$/ (^ awal, $ akhir, satu atau lebih karakter A-Z, a-z, 0-9). Tanda
 *    baca atau karakter lain -> CODE_CHARS_MESSAGE.
 * 3. Bila panjang diketahui (validCodeLength), kode harus PERSIS sepanjang itu, kalau tidak "Kode harus N karakter."
 * 4. Bila panjang tidak diketahui, kode harus 4 sampai 12 karakter, kalau tidak CODE_RANGE_MESSAGE.
 * 5. Lolos -> `{ ok: true, code, message: "" }`.
 * Kasus tepi: `code` selalu terisi hasil rapi walau gagal (dipakai untuk menampilkan ulang). Efek samping: tidak ada.
 * Kalau diubah: bila pemeriksaan huruf-angka dihapus, karakter aneh ikut dikirim ke backend (backend tetap memvalidasi,
 * tetapi pengguna baru tahu setelah menunggu balasan).
 */
/** Periksa kode: 4 sampai 12 huruf atau angka, dan tepat sepanjang `length` bila panjangnya diketahui. */
export function validateCode(raw: unknown, length?: number | null): CodeCheck {
  // Rapikan kode.
  const code = normaliseCode(raw);
  // Kosong: pesan wajib diisi.
  if (!code) return { ok: false, code, message: CODE_EMPTY_MESSAGE };
  // Hanya huruf dan angka: selain itu pesan karakter.
  if (!/^[A-Za-z0-9]+$/.test(code)) return { ok: false, code, message: CODE_CHARS_MESSAGE };
  // Panjang kode yang diharapkan situs (bila diketahui).
  const known = validCodeLength(length);
  // Panjang tidak sama dengan yang diharapkan: pesan panjang pasti.
  if (known !== null && code.length !== known) return { ok: false, code, message: `Kode harus ${known} karakter.` };
  // Di luar rentang panjang umum: pesan rentang.
  if (code.length < CODE_MIN_LENGTH || code.length > CODE_MAX_LENGTH) return { ok: false, code, message: CODE_RANGE_MESSAGE };
  // Lolos: kode bersih tanpa pesan.
  return { ok: true, code, message: "" };
}

/**
 * codePlaceholder: teks abu-abu contoh di kolom kode (atribut placeholder). Parameter: length (angka, null, atau undefined).
 * Nilai kembali: "N karakter" bila panjang diketahui dan masuk akal, selain itu "Kode dari email". Efek samping: tidak ada.
 */
/** Teks contoh di kolom kode: panjangnya bila diketahui. */
export function codePlaceholder(length: number | null | undefined): string {
  // Panjang kode yang diketahui.
  const known = validCodeLength(length);
  // Bila diketahui: "N karakter"; selain itu teks umum.
  return known !== null ? `${known} karakter` : "Kode dari email";
}

/**
 * AwaitingCodeRow: bentuk MINIMAL baris status agen yang dibutuhkan untuk memutuskan "sedang menunggu kode atau tidak".
 * Dengan tipe sekecil ini, file ini tidak bergantung pada tipe AgentApplyRow yang besar (AgentApplyRow cukup memenuhi bentuk
 * ini). Nama properti di komentar menunjuk asal datanya di basis data: automation_queue (antrean tugas agen) dan
 * application_logs (log percobaan).
 */
/** Baris status agen yang dibaca untuk keputusan menunggu kode (AgentApplyRow memenuhi bentuk ini). */
export interface AwaitingCodeRow {
  /** automation_queue.status */
  status?: string | null;
  /** application_logs.status percobaan terbaru */
  log_status?: string | null;
  /** details.awaiting_until (ISO) */
  awaiting_until?: string | null;
  /** details.code_length */
  code_length?: number | null;
  /** details.reason */
  reason?: string | null;
}

/**
 * AwaitingCodeState: hasil keputusan. `waiting` true bila agen sedang menunggu kode; `secondsLeft` = sisa detik (0 bila tidak
 * menunggu); `codeLength` = panjang kode yang diketahui (atau null).
 */
export interface AwaitingCodeState {
  waiting: boolean; // apakah agen sedang menunggu kode
  /** Detik tersisa sampai agen berhenti menunggu; 0 bila tidak menunggu. */
  secondsLeft: number;
  codeLength: number | null; // panjang kode bila diketahui
}

// Satu objek bersama untuk hasil "tidak menunggu", dikembalikan berkali-kali oleh awaitingCodeState. Karena objek yang sama
// dibagikan ke banyak pemanggil, pemanggil tidak boleh mengubah isinya (tidak dibekukan dengan Object.freeze).
const NOT_WAITING: AwaitingCodeState = { waiting: false, secondsLeft: 0, codeLength: null };

/**
 * awaitingCodeState: memutuskan apakah agen SEKARANG sedang menunggu kode dari pengguna.
 *
 * Parameter: row (baris status agen; boleh null) dan now (waktu pembanding dalam milidetik; bawaan Date.now(), dijadikan
 * parameter agar tes bisa memberi waktu palsu). Nilai kembali: AwaitingCodeState.
 * Langkah kerja
 * 1. Tidak ada baris, atau log terbaru bukan "awaiting_code" -> tidak menunggu.
 * 2. Status antrean ADA (teks) tetapi bukan "processing" -> tidak menunggu (tugas pending, selesai, atau gagal).
 * 3. Ubah awaiting_until (teks ISO) menjadi milidetik dengan Date.parse; bukan teks atau tidak sah -> NaN -> tidak menunggu.
 *    `now` yang tidak terbatas juga -> tidak menunggu.
 * 4. Sisa = until - now. Sisa <= 0 (waktu habis) -> tidak menunggu.
 * 5. Menunggu: secondsLeft = Math.ceil(sisa / 1000) (dibulatkan ke atas agar tidak menampilkan 00:00 saat masih ada sisa),
 *    dipotong paling besar MAX_WAIT_SECONDS; codeLength lewat validCodeLength.
 * Efek samping: tidak ada. Kalau diubah: bila syarat langkah 2 dihapus, log awaiting_code basi dari percobaan lama memunculkan
 * kolom kode padahal agennya sudah selesai atau menunggu giliran. Bila Math.ceil diganti Math.floor, hitung mundur
 * menampilkan 00:00 satu detik lebih awal.
 */
/**
 * Agen menunggu kode bila log terbaru berstatus awaiting_code, awaiting_until masih di depan, dan tugas
 * antreannya belum selesai (processing, atau status antrean belum diketahui). Tugas yang menunggu giliran
 * (pending), selesai, atau gagal tidak menunggu: log awaiting_code yang tersisa dari percobaan lama tidak
 * boleh memunculkan kolom kode.
 */
export function awaitingCodeState(row: AwaitingCodeRow | null | undefined, now: number = Date.now()): AwaitingCodeState {
  // Bukan log awaiting_code: tidak menunggu.
  if (!row || row.log_status !== "awaiting_code") return NOT_WAITING;
  // Tugas bukan processing (sudah selesai atau gagal): tidak menunggu.
  if (typeof row.status === "string" && row.status !== "processing") return NOT_WAITING;
  // Batas waktu menunggu dalam milidetik.
  const until = typeof row.awaiting_until === "string" ? Date.parse(row.awaiting_until) : NaN;
  // Waktu tidak valid: tidak menunggu.
  if (!Number.isFinite(until) || !Number.isFinite(now)) return NOT_WAITING;
  // Sisa waktu dalam milidetik.
  const ms = until - now;
  // Sudah lewat: tidak menunggu.
  if (ms <= 0) return NOT_WAITING;
  // Menunggu: sisa detik (maksimal 15 menit) dan panjang kode.
  return { waiting: true, secondsLeft: Math.min(MAX_WAIT_SECONDS, Math.ceil(ms / 1000)), codeLength: validCodeLength(row.code_length) };
}

/**
 * isCodeTimeout: apakah percobaan terbaru berakhir tanpa kode yang diterima?
 *
 * `Pick<AwaitingCodeRow, "log_status" | "reason">` = tipe baru yang hanya memuat dua properti itu dari AwaitingCodeRow
 * (seperti memilih dua kolom dari tabel), jadi pemanggil cukup mengirim dua properti tersebut.
 * Nilai kembali: true bila baris ada, log_status = "ready", dan reason = "code_timeout" atau "code_rejected".
 * `!!row` (dua tanda seru) = ubah nilai apa pun menjadi true atau false. Efek samping: tidak ada.
 * Kalau diubah: menambah alasan baru (mis. "code_invalid") ke kondisi membuat kartu yang gagal karena alasan itu ikut
 * dikelompokkan sebagai "bisa dijalankan ulang".
 */
/**
 * Percobaan terbaru berakhir tanpa kode yang diterima: tidak dimasukkan tepat waktu (reason code_timeout) atau
 * 3 kode ditolak situs (reason code_rejected). Keduanya belum terkirim dan bisa dijalankan ulang.
 */
export function isCodeTimeout(row: Pick<AwaitingCodeRow, "log_status" | "reason"> | null | undefined): boolean {
  // Berhenti karena kode tidak dimasukkan atau ditolak (status ready dengan alasan code_timeout atau code_rejected).
  return !!row && row.log_status === "ready" && (row.reason === "code_timeout" || row.reason === "code_rejected");
}

/**
 * pollIntervalMs: menentukan jeda (milidetik) sebelum status agen dimuat ulang.
 *
 * Parameter: rows = kumpulan baris status (`Iterable` = apa pun yang bisa di-loop dengan for...of, mis. array atau Set);
 * now = waktu pembanding. Nilai kembali: CODE_POLL_MS (5 detik) bila ada SATU SAJA agen yang menunggu kode, selain itu
 * AGENT_POLL_MS (15 detik). Langkah kerja: loop semua baris; begitu ada yang waiting, langsung return. Efek samping: tidak ada.
 * Dipakai di src/routes/approvals.tsx untuk mengatur interval polling. Kalau diubah: bila loop dibuang dan selalu
 * mengembalikan 15 detik, hitung mundur dan kolom kode terlambat bereaksi saat agen meminta kode.
 */
/** Jeda muat ulang status agen: 5 detik bila ada agen yang menunggu kode, selain itu 15 detik. */
export function pollIntervalMs(rows: Iterable<AwaitingCodeRow | null | undefined>, now: number = Date.now()): number {
  // Ada baris yang menunggu kode: polling cepat (5 detik).
  for (const row of rows) if (awaitingCodeState(row, now).waiting) return CODE_POLL_MS;
  // Selain itu polling santai (15 detik).
  return AGENT_POLL_MS;
}

/**
 * formatCountdown: mengubah detik menjadi teks hitung mundur "mm:ss", mis. 75 -> "01:15", 600 -> "10:00", minus atau NaN -> "00:00".
 * Langkah kerja: (1) total = detik dibulatkan ke bawah, atau 0 bila bukan angka terbatas atau tidak positif; (2) menit = total
 * dibagi 60 dibulatkan ke bawah; (3) detik = sisa bagi (`%` = modulo); (4) padStart(2, "0") melengkapi angka satu digit dengan
 * "0" di depan. Efek samping: tidak ada. Kalau diubah: tanpa padStart, 5 detik tampil "0:5".
 */
/** Detik -> "mm:ss" (tidak pernah negatif). */
export function formatCountdown(seconds: number): string {
  // Detik bulat tidak negatif.
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  // Menit dua digit.
  const mm = String(Math.floor(total / 60)).padStart(2, "0");
  // Detik dua digit.
  const ss = String(total % 60).padStart(2, "0");
  // Format mm:ss.
  return `${mm}:${ss}`;
}

/**
 * codeAccepted: apakah jawaban backend berarti kode berhasil diteruskan ke agen?
 * Parameter: res (unknown, isi jawaban). Nilai kembali: true hanya bila res objek (bukan null) dan res.accepted persis true.
 * `(res as { accepted?: unknown }).accepted` = type assertion supaya TypeScript mengizinkan membaca properti `accepted`.
 * Efek samping: tidak ada. Kalau diubah: bila pemeriksaan `=== true` dilonggarkan jadi "ada isi" (truthy), jawaban seperti
 * { accepted: "no" } akan dianggap sukses.
 */
/** Jawaban 202 dari backend: hanya { accepted: true } yang berarti kode diteruskan ke agen. */
export function codeAccepted(res: unknown): boolean {
  // Diterima hanya bila accepted persis true.
  return typeof res === "object" && res !== null && (res as { accepted?: unknown }).accepted === true;
}

/**
 * securityCodeErrorMessage: menerjemahkan status HTTP (dan kode galat dari badan jawaban) menjadi kalimat untuk pengguna.
 *
 * Parameter: status (angka status HTTP, atau undefined bila permintaan tidak sampai ke server), error (kode galat dari
 * server seperti "invalid_job" atau "too_many_codes"; opsional). Nilai kembali: string pesan.
 * Langkah kerja: `switch` mencocokkan status: 400 (kode tak valid atau tugas tak dikenal), 401 (sesi habis), 404 (tugas tak
 * ada), 409 (agen sudah tidak menunggu), 429 (batas kode tercapai bila error "too_many_codes", atau terlalu sering mencoba),
 * 503 (fitur belum aktif), undefined (server tak terjangkau), dan `default` untuk status lain.
 * Efek samping: tidak ada. Kalau diubah: kode galat di sini harus sama dengan yang dikirim backend. Menghapus `case 409`
 * membuat pengguna yang terlambat mengirim kode hanya melihat pesan umum "Kode belum bisa dikirim".
 */
/**
 * Status HTTP dan kode galat dari POST /api/agent/security-code -> pesan singkat untuk pengguna.
 * 400 invalid_code | invalid_job, 401, 404, 409 agent_not_waiting, 429 too_many_codes, 503 feature_unavailable,
 * 500. `status` kosong berarti permintaan tidak sampai ke server.
 */
export function securityCodeErrorMessage(status: number | undefined, error?: string | null): string {
  // Pesan menurut status HTTP.
  switch (status) {
    // 400: permintaan salah.
    case 400:
      return error === "invalid_job" ? "Tugas agen ini tidak dikenali. Muat ulang halaman, lalu coba lagi." : CODE_RANGE_MESSAGE; // kode invalid_job: tugas tidak dikenal; selain itu pesan rentang
    // 401: sesi berakhir.
    case 401:
      return "Sesi masuk sudah berakhir. Masuk lagi, lalu kirim kodenya."; // pesan
    // 404: tugas tidak ditemukan.
    case 404:
      return "Tugas agen tidak ditemukan. Muat ulang halaman, lalu coba lagi."; // pesan
    // 409: agen tidak menunggu kode lagi.
    case 409:
      return "Agen sudah tidak menunggu kode. Bila lamaran belum terkirim, jalankan agen lagi untuk meminta kode baru."; // pesan
    // 429: terlalu sering.
    case 429:
      // Batas kode per percobaan tercapai.
      return error === "too_many_codes"
        ? `Batas ${MAX_CODES_PER_ATTEMPT} kode untuk percobaan ini sudah tercapai.` // pesan batas kode
        : "Terlalu sering mencoba. Tunggu sebentar, lalu kirim lagi."; // pesan terlalu sering
    // 503: fitur belum aktif di server.
    case 503:
      return "Fitur kode keamanan belum aktif di server."; // pesan
    // Tanpa status: server tidak terjangkau.
    case undefined:
      return "Server belum bisa dihubungi. Periksa koneksimu, lalu coba lagi."; // pesan
    // Status lain.
    default:
      return "Kode belum bisa dikirim. Coba lagi sebentar lagi."; // pesan umum
  }
}

/**
 * describeSecurityCodeError: menerjemahkan galat yang dilempar apiFetch menjadi pesan untuk pengguna.
 *
 * Parameter: err bertipe unknown (galat apa pun). Nilai kembali: string pesan (selalu ada).
 * Langkah kerja: (1) `err as {...} | null | undefined` mempersempit tipe agar `e?.status` dan `e?.message` bisa dibaca;
 * (2) status dipakai bila bertipe angka; (3) bila `message` berupa teks, coba JSON.parse (badan jawaban server berbentuk
 * JSON seperti {"error":"invalid_job"}) dan ambil field `error` bila teks; (4) bila isi bukan JSON, blok catch menelan
 * galat parsingnya dan `error` tetap null; (5) serahkan ke securityCodeErrorMessage.
 * Kasus tepi: teks mentah dari server tidak pernah ditampilkan, hanya kode galatnya yang dipetakan ke kalimat tetap.
 * Efek samping: tidak ada. Kalau diubah: bila e.message ditampilkan langsung, pengguna bisa melihat teks teknis atau JSON.
 */
/**
 * Galat yang dilempar apiFetch (ApiError: `status`, dan `message` berisi teks jawaban server) -> pesan untuk
 * pengguna. Hanya kode galat dari server (`error`) yang dibaca; teks mentahnya tidak pernah ditampilkan.
 */
export function describeSecurityCodeError(err: unknown): string {
  // Ambil status dan pesan dari galat.
  const e = err as { status?: unknown; message?: unknown } | null | undefined;
  // Status HTTP bila angka.
  const status = typeof e?.status === "number" ? e.status : undefined;
  // Kode galat dari server (null bila tidak ada).
  let error: string | null = null;
  // Pesan galat berisi JSON dari server:
  if (typeof e?.message === "string") {
    try { // parse JSON bisa gagal
      // Parse isi pesan.
      const body: unknown = JSON.parse(e.message);
      // Ambil properti error.
      const value = typeof body === "object" && body !== null ? (body as { error?: unknown }).error : undefined;
      // Bila teks: simpan.
      if (typeof value === "string") error = value;
    } catch { // bukan JSON
      /* bukan JSON */
    }
  }
  // Pesan akhir sesuai status dan kode.
  return securityCodeErrorMessage(status, error);
}

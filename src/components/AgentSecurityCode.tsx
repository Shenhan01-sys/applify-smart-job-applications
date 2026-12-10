/**
 * ============================================================================================
 * AgentSecurityCode.tsx : kolom "Masukkan kode keamanan" saat agen menunggu kode dari email
 * ============================================================================================
 *
 * PERAN FILE
 * Sebagian formulir lowongan (misalnya Greenhouse) mengirim kode sekali pakai ke email pelamar
 * SESUDAH tombol kirim ditekan. Worker (agen yang mengisi formulir dengan Playwright) lalu menahan
 * formulir yang sudah terisi sampai 10 menit. File ini menampilkan kolom bagi pengguna untuk mengetik
 * kode itu, lengkap dengan hitung mundur, dan meneruskannya ke agen lewat backend. Bila waktu habis
 * tanpa kode, file ini menampilkan langkah "Perlu dicek" dan tombol "Jalankan agen lagi" untuk meminta
 * kode baru. Kode TIDAK disimpan di mana pun: hanya hidup di kolom isian, dikirim sekali ke backend,
 * lalu dikosongkan.
 *
 * POSISI DI ALUR APPLIFY
 *   Worker menulis log application_logs berstatus "awaiting_code" (worker/src/handlers/apply.ts)
 *   -> halaman /approvals membaca log itu bersama baris antrean menjadi AgentApplyRow
 *      (src/lib/agentApplyRows.ts, src/services/emailApplyService.ts) dan polling lebih rapat 5 detik
 *   -> src/routes/approvals.tsx menggambar <AgentSecurityCode row={emailData.agent[id]} /> pada kartu yang
 *      sudah approved, belum kedaluwarsa, dan belum terkirim
 *   -> pengguna mengetik kode -> automationApi.submitSecurityCode() (src/services/automationApi.ts)
 *      -> POST /api/agent/security-code { queue_job_id, code } (backend/api/routes/agent-code.ts)
 *      -> worker mengambil kode itu, memasukkannya ke formulir, lalu menekan kirim lagi.
 *   Fungsi pembantu murni (validasi, hitung mundur, teks) ada di src/lib/securityCode.ts.
 *
 * ANALOGI LARAVEL
 *   Mirip halaman verifikasi OTP: Livewire/Blade form dengan satu input kode, countdown, dan tombol
 *   "Kirim ulang". Bedanya, kode tidak diperiksa di Laravel milik kita, melainkan diteruskan ke situs
 *   lowongan (pihak ketiga) oleh worker, sehingga "kode salah" baru diketahui lewat log berikutnya.
 *
 * DAFTAR ISI
 *   - INPUT_CLASS / BUTTON_CLASS : string kelas Tailwind yang dipakai bersama.
 *   - Props                      : data dari induk (id persetujuan, baris status agen, dua callback).
 *   - useSecondTick              : hook kecil agar komponen digambar ulang tiap detik (untuk hitung mundur).
 *   - AgentSecurityCode          : komponen utama; memilih salah satu dari 4 tampilan (kolom kode,
 *                                  catatan waktu habis, catatan "agen berjalan lagi", atau langkah + tombol rerun).
 *   - NeedsCheckSteps            : kotak langkah "Perlu dicek".
 *   - Note                       : kotak catatan kecil (nada info/started).
 *   - RerunButton                : tombol "Jalankan agen lagi" (POST /api/approvals/:id/rerun).
 *   - CodeForm                   : form kode dengan validasi, hitung mundur, tempel, dan kirim.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   1. "Apakah kode keamanan disimpan di database atau localStorage?"
 *      Tidak. Kode hanya ada di state `value` milik CodeForm, dikirim sekali dalam body POST, lalu
 *      setValue("") mengosongkannya begitu backend menjawab accepted. Kode juga tidak dicatat di log.
 *   2. "Dari mana komponen tahu agen sedang menunggu kode?"
 *      Dari `row` (AgentApplyRow): log_status "awaiting_code", awaiting_until masih di masa depan, dan
 *      status antrean "processing". Semua dihitung fungsi murni awaitingCodeState() di src/lib/securityCode.ts.
 *   3. "Kenapa CodeForm diberi `key` yang berubah?"
 *      Dengan key `${queueJobId}|${logged_at}`, tiap log baru (misalnya kode salah lalu agen meminta lagi)
 *      membuat React membuang CodeForm lama dan memasang yang baru, sehingga isian, error, dan status
 *      "terkirim" bersih. Tanpa key, kode lama bisa tertinggal di kolom.
 *   4. "Bagaimana hitung mundur bisa bergerak tiap detik?"
 *      secondsLeft dihitung dari Date.now() setiap kali komponen dirender. useSecondTick memicu render ulang
 *      tiap 1000 ms selama agen menunggu; interval dihentikan (cleanup) begitu tidak menunggu lagi.
 */

// React = pustaka UI. Hook yang dipakai di file ini:
//  - useState  : variabel milik komponen; setX(nilai) menyimpan nilai baru dan memicu render ulang (fungsi
//                komponen dipanggil lagi, hasil JSX dibandingkan dengan yang lama, hanya selisihnya yang diubah di browser).
//  - useEffect : kode yang jalan SESUDAH komponen tampil, dan jalan lagi bila nilai di array dependensi berubah.
//                Fungsi yang dikembalikan di dalamnya adalah "cleanup" (dibereskan saat dependensi berubah atau komponen dicopot).
//  - useRef    : kotak penyimpan nilai yang bertahan antar render, tetapi mengubahnya TIDAK memicu render ulang.
//  - useId     : ID unik stabil untuk menghubungkan label dengan input (aksesibilitas).
// `type ClipboardEvent`, `type FormEvent` = tipe TypeScript untuk event tempel dan event submit form (tidak ada di JavaScript akhir).
import { useEffect, useId, useRef, useState, type ClipboardEvent, type FormEvent } from "react";
// lucide-react = pustaka ikon SVG; tiap ikon adalah komponen. Clock = jam (hitung mundur), KeyRound = kunci (judul kolom kode),
// Loader2 = spinner berputar, AlertCircle/CheckCircle2 = ikon galat dan sukses.
import { AlertCircle, CheckCircle2, Clock, KeyRound, Loader2 } from "lucide-react";
// AgentApplyRow = bentuk data "status agen untuk satu persetujuan" (gabungan baris antrean + log percobaan terbaru).
// isAgentApplyActive(row) = true bila tugas agen masih pending/processing atau sedang menunggu kode/login.
// Alias "@/" = folder src/.
import { isAgentApplyActive, type AgentApplyRow } from "@/lib/agentApplyStatus";
// questionsToAnswer(row) = daftar pertanyaan formulir yang belum terjawab dan harus dijawab pengguna. Dipakai di sini hanya untuk
// menahan tombol "Jalankan agen lagi" bila masih ada pertanyaan (komponen AgentQuestions punya tombol jalankan ulang sendiri).
import { questionsToAnswer } from "@/lib/formQuestions";
// Dari src/lib/securityCode.ts (fungsi murni dan teks):
//  - CODE_MAX_LENGTH                    : panjang maksimum kode (12), dipakai pada maxLength input dan pemotongan tempelan.
//  - CODE_RERUN_*, SECURITY_CODE_*      : teks label/heading/pesan agar tidak tersebar sebagai string di JSX.
//  - awaitingCodeState(row)             : apakah agen sedang menunggu kode, sisa detik, dan panjang kode yang diketahui.
//  - codeAccepted(res)                  : true hanya bila jawaban backend persis { accepted: true }.
//  - codePlaceholder(len)               : teks contoh di kolom ("8 karakter" atau "Kode dari email").
//  - describeSecurityCodeError(err)     : galat HTTP dari backend -> kalimat untuk pengguna.
//  - formatCountdown(detik)             : 125 -> "02:05".
//  - isCodeTimeout(row)                 : percobaan terakhir berakhir tanpa kode (code_timeout atau code_rejected).
//  - normaliseCode(teks)                : membuang spasi dan tanda hubung dari kode yang ditempel.
//  - validateCode(teks, panjang)        : memeriksa 4-12 huruf/angka (dan tepat `panjang` bila diketahui).
import {
  CODE_MAX_LENGTH, // panjang maksimum kode yang boleh diketik
  CODE_RERUN_BUSY_LABEL, // label tombol saat agen sedang diantre ulang
  CODE_RERUN_LABEL, // label tombol jalankan ulang agen
  CODE_RERUN_STARTED_TEXT, // teks bahwa agen dijalankan lagi
  SECURITY_CODE_EXPIRED_TEXT, // teks bila waktu menunggu kode habis
  SECURITY_CODE_FORWARDED_TEXT, // teks bahwa kode sudah diteruskan ke agen
  SECURITY_CODE_HEADING, // judul kartu kode keamanan
  SECURITY_CODE_INTRO, // pengantar: kode dikirim portal ke email pengguna
  SECURITY_CODE_LABEL, // label kolom kode
  SECURITY_CODE_SEND_LABEL, // label tombol kirim kode
  SECURITY_CODE_SENDING_LABEL, // label tombol saat mengirim
  awaitingCodeState, // membaca log agen: apakah agen sedang menunggu kode dan berapa lama lagi
  codeAccepted, // memeriksa jawaban backend: kode diterima atau tidak
  codePlaceholder, // placeholder kolom kode sesuai panjang yang diharapkan
  describeSecurityCodeError, // galat pengiriman kode menjadi pesan Indonesia
  formatCountdown, // detik menjadi teks mm:dd hitung mundur
  isCodeTimeout, // apakah log agen berakhir karena batas waktu kode
  normaliseCode, // merapikan teks kode (spasi dibuang)
  validateCode, // memeriksa kode sebelum dikirim
// Akhir impor dari "@/lib/securityCode".
} from "@/lib/securityCode";
// Judul dan daftar langkah "Perlu dicek" (buka email, masukkan kode di halaman situs, kirim sendiri). Sumber teks: src/lib/needsCheck.ts.
import { NEEDS_CHECK_HEADING, NEEDS_CHECK_STEPS } from "@/lib/needsCheck";
// automationApi = kumpulan fungsi pemanggil backend Fastify (src/services/automationApi.ts), mirip kelas Service yang memanggil
// route API Laravel. Di sini dipakai submitSecurityCode() -> POST /api/agent/security-code.
import { automationApi } from "@/services/automationApi";
// rerunApproval(id) = POST /api/approvals/:id/rerun, mengantre ulang tugas apply yang sama. describeRerunError = status HTTP
// (404, 409, 410, 422, 429, ...) menjadi pesan Indonesia. Keduanya ada di src/services/formAnswerService.ts.
import { describeRerunError, rerunApproval } from "@/services/formAnswerService";

// Dua konstanta string berisi kelas Tailwind CSS (gaya ditulis langsung di atribut class, bukan file CSS terpisah).
// INPUT_CLASS : gaya kolom kode. Poin yang perlu diingat: font-mono + tracking-wider supaya karakter kode mudah dibaca;
//   `aria-[invalid=true]:border-red-400` = varian Tailwind yang mewarnai tepi merah hanya saat atribut aria-invalid="true";
//   `text-base md:text-sm` = huruf 16 px di ponsel dan 14 px di layar lebar (alasan pastinya tidak tercatat di kode;
//   kemungkinan agar browser iOS tidak memperbesar halaman saat kolom difokuskan).
// BUTTON_CLASS : gaya tombol biru utama; `min-h-11` (44 px) = ukuran sentuh minimum.
// Dipisah jadi konstanta karena dipakai dua tombol (CodeForm dan RerunButton) dan satu input.
const INPUT_CLASS =
  "mt-1 w-full rounded-lg bg-white border-2 border-black/[10%] px-3 font-mono text-base tracking-wider md:text-sm focus:border-[#0A5BE0]/50 focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/10 aria-[invalid=true]:border-red-400"; // kelas Tailwind kolom kode (font monospasi)
// Kelas tampilan tombol bersama (konstanta).
const BUTTON_CLASS =
  "inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[#0A5BE0] px-4 text-sm font-semibold text-white transition hover:bg-[#0256d3] disabled:cursor-not-allowed disabled:opacity-60"; // kelas Tailwind tombol utama biru

/**
 * Props = kontrak data dari induk (routes/approvals.tsx). `interface` = fitur TypeScript untuk mendeskripsikan bentuk objek,
 * diperiksa saat build, bukan saat berjalan. Analogi Laravel: daftar variabel yang dikirim controller ke view.
 *
 *  - approvalId : id baris approval_requests (dipakai untuk rerun dan untuk callback).
 *  - row        : status agen untuk persetujuan ini; `null | undefined` bila belum terbaca (komponen lalu tidak menggambar apa pun).
 *  - onRerun, onCodeSent : callback; lihat komentar masing-masing di bawah.
 */
interface Props {
  approvalId: string; // id persetujuan
  row: AgentApplyRow | null | undefined; // status agen terbaru (log dan antrean), bisa null
  /** Dipanggil sesudah backend menerima tugas ulang (kode tidak dimasukkan tepat waktu), supaya halaman memulai polling. */
  onRerun: (approvalId: string) => void;
  /** Dipanggil sesudah backend menerima kode, supaya halaman segera membaca status agen yang baru. */
  onCodeSent: (approvalId: string) => void;
}

/**
 * Custom hook (fungsi berawalan `use` yang memanggil hook lain). Tujuannya SATU: memaksa komponen yang memakainya
 * dirender ulang tiap detik selama `enabled` true, supaya angka hitung mundur (dihitung dari Date.now() di awaitingCodeState)
 * ikut bergerak. Nilai tick-nya sendiri tidak dipakai.
 *
 * Langkah: (1) `useState(0)` menyediakan penghitung; (2) `useEffect` memasang setInterval 1000 ms bila enabled;
 * (3) fungsi cleanup yang dikembalikan memanggil clearInterval saat enabled berubah atau komponen dicopot.
 *
 * Kasus tepi: bila enabled false, effect keluar tanpa memasang interval (tidak ada render sia-sia).
 * Kalau diubah: menghapus cleanup membuat interval lama terus berjalan setelah agen berhenti menunggu (kebocoran);
 * mengubah 1000 menjadi nilai lain mengubah ketelitian hitung mundur, bukan sisa waktu aslinya.
 */
/** Penanda detik: membuat komponen digambar ulang tiap detik selama `enabled`, tanpa menyimpan apa pun. */
// Hook kecil buatan sendiri (nama berawalan use). Saat enabled true, memaksa render ulang tiap detik supaya hitung mundur bergerak; saat false tidak ada timer. Cara lain yang hasilnya sama: menyimpan sisa detik di state dan mengurangi di setiap tik, atau library timer. Kalau diubah: tanpa clearInterval di cleanup timer menumpuk setiap kali komponen dirender ulang.
function useSecondTick(enabled: boolean): void {
  // Destructuring array dengan elemen pertama dilewati (koma kosong): nilai state tidak dibaca, hanya setter-nya yang dipakai.
  const [, setTick] = useState(0);
  useEffect(() => { // efek: pasang timer bila enabled
    if (!enabled) return; // tidak aktif: tidak ada timer
    // `(n) => n + 1` = bentuk "updater function": React memberi nilai terbaru, sehingga aman walau beberapa update bertumpuk.
    // window.setInterval mengembalikan nomor pengenal timer; disimpan di `t` untuk dibatalkan pada cleanup.
    const t = window.setInterval(() => setTick((n) => n + 1), 1000);
    return () => window.clearInterval(t); // cleanup: hentikan timer
  }, [enabled]); // dependency: pasang ulang bila enabled berubah
}

/**
 * Komponen utama (default export). Mengembalikan SATU dari lima hasil, diperiksa berurutan dari atas ke bawah:
 *   1. Agen sedang menunggu kode dan ada queue_job_id -> <CodeForm> (kolom kode + hitung mundur).
 *   2. Log masih "awaiting_code" tetapi waktunya sudah lewat dan tugas masih "processing" -> catatan "Waktu menunggu kode habis"
 *      (jaga agar kartu tidak mendadak kosong sebelum log penutup terbaca).
 *   3. Tugas agen masih aktif (pending/processing/menunggu) -> catatan hijau "Agen berjalan lagi" bila tugas itu hasil
 *      tombol rerun di sini (rerunStarted), kalau tidak null.
 *   4. Percobaan terakhir berakhir tanpa kode (isCodeTimeout) dan tidak ada pertanyaan yang menunggu jawaban
 *      -> <NeedsCheckSteps> + <RerunButton>.
 *   5. Selain itu null (tidak menggambar apa pun).
 *
 * @param approvalId  id persetujuan.
 * @param row         status agen; boleh null/undefined.
 * @param onRerun     dipanggil sesudah backend menerima tugas ulang, agar induk mulai polling lebih rapat dan menandai kartu "pending".
 * @param onCodeSent  dipanggil sesudah backend menerima kode, agar induk segera memuat ulang status agen.
 *
 * Efek samping: tidak ada pemanggilan jaringan langsung di komponen ini; CodeForm dan RerunButton yang memanggil API.
 * Hook di sini: useSecondTick, useState, useRef, useEffect (semuanya dipanggil tanpa syarat sebelum return mana pun).
 *
 * Kalau diubah: urutan if sangat berpengaruh. Contoh, memindahkan blok 3 (`if (active)`) di atas blok 1 akan menyembunyikan
 * kolom kode, sebab tugas yang menunggu kode juga dihitung "aktif" oleh isAgentApplyActive.
 */
/**
 * "Masukkan kode keamanan": sebagian formulir lowongan mengirim kode sekali pakai ke email pelamar sesudah
 * tombol kirim ditekan. Worker menahan formulir sampai 10 menit (log awaiting_code) dan kolom ini
 * meneruskan kode ke agen lewat backend. Bila waktunya habis tanpa kode (log ready, reason code_timeout),
 * tersedia tombol "Jalankan agen lagi" untuk meminta kode baru.
 *
 * Kode hanya hidup di kolom isian ini: tidak masuk localStorage, tidak dicatat, dan dikosongkan begitu
 * backend menerimanya.
 */
// KONSEP: sebagian portal mengirim kode sekali pakai ke email pelamar sebelum formulir bisa dikirim. Worker menunggu (log berstatus awaiting_code). Komponen ini menampilkan kolom kode; pengguna mengetik kode, backend meneruskannya ke worker yang masih menunggu (POST /api/agent/security-code dengan id tugas antrean dan kode).
// Contoh: portal mengirim "483920"; pengguna mengetik lalu menekan kirim. Hasil: jawaban { accepted: true }, kartu menampilkan "kode diteruskan ke agen". Bila waktu habis: kartu menampilkan teks kedaluwarsa dan tombol jalankan ulang. Bila kode salah format: pesan di bawah kolom; bila server menolak atau jaringan gagal: pesan galat dan kolom tetap bisa dicoba lagi.
// Kalau diubah: bila validateCode dilewati, kode kosong atau dengan spasi dikirim dan worker kehabisan waktu; bila id tugas antrean (queueJobId) salah, kode terkirim ke tugas lain atau ditolak.
export default function AgentSecurityCode({ approvalId, row, onRerun, onCodeSent }: Props) {
  // `row?.log_status` = optional chaining: bila row null/undefined hasilnya undefined (tidak melempar galat).
  // awaitingLog : log percobaan terbaru bertanda "agen menunggu kode" (belum tentu masih berlaku; waktunya dicek di bawah).
  const awaitingLog = row?.log_status === "awaiting_code";
  // Render ulang tiap detik hanya selama log menunggu kode, agar hitung mundur bergerak.
  useSecondTick(awaitingLog);
  // state = { waiting, secondsLeft, codeLength }. waiting true hanya bila: log awaiting_code, status antrean "processing"
  // (atau belum diketahui), dan awaiting_until masih di depan. Fungsi murni di src/lib/securityCode.ts; sisa detik dibatasi 15 menit.
  const state = awaitingCodeState(row);
  // active = ada tugas agen yang masih berjalan atau menunggu (pending, processing, menunggu kode, atau menunggu login).
  const active = isAgentApplyActive(row);
  // rerunStarted : pengguna baru menekan "Jalankan agen lagi" dan tugas ulangnya masih berjalan (untuk catatan hijau).
  const [rerunStarted, setRerunStarted] = useState(false);

  // useRef(false) = penanda "tadi tugas pernah aktif", disimpan antar render tanpa memicu render ulang.
  // Effect di bawah: begitu `active` berubah dari true menjadi false (tugas ulang selesai), reset rerunStarted
  // agar catatan "Agen berjalan lagi" hilang. Dependensi [active] = effect jalan hanya saat nilai active berubah.
  // Catatan "Agen berjalan lagi" hanya selama tugas ulang itu berjalan.
  const wasActive = useRef(false);
  // (effect ke-2 di file ini; penjelasan di komentar tentang wasActive di atas)
  useEffect(() => {
    if (active) wasActive.current = true; // catat bahwa agen sempat aktif
    else if (wasActive.current) { // agen baru selesai
      wasActive.current = false; // reset penanda
      setRerunStarted(false); // hilangkan catatan "dijalankan lagi" agar kartu bisa menampilkan keadaan baru
    }
  }, [active]); // dependency: jalankan ulang bila active berubah

  // `a ?? b` = nullish coalescing: pakai b hanya bila a null/undefined. Hasil "" berarti belum ada id tugas.
  const queueJobId = row?.queue_job_id ?? "";
  // Kasus 1: tampilkan form kode. Syarat id tugas diperlukan karena POST /api/agent/security-code menerima queue_job_id.
  // Pada <CodeForm> di bawah: `key` = trik React; saat nilainya berubah React membuang komponen lama dan membuat yang baru
  // (isian kosong). `onSent={() => onCodeSent(approvalId)}` membungkus callback induk agar membawa id persetujuan.
  if (state.waiting && queueJobId) {
    // Log baru (misalnya kode salah, agen meminta lagi) = formulir baru yang kosong.
    return (
      // Komponen CodeForm.
      <CodeForm
        // key unik penanda elemen daftar untuk React.
        key={`${queueJobId}|${row?.logged_at ?? ""}`}
        // ID tugas antrean.
        queueJobId={queueJobId}
        // Sisa detik berlaku.
        secondsLeft={state.secondsLeft}
        // Panjang kode.
        codeLength={state.codeLength}
        // Saat kode terkirim: beri tahu induk.
        onSent={() => onCodeSent(approvalId)}
      />
    );
  }
  // Kasus 2: log masih awaiting_code tetapi waktunya habis (waiting false) dan tugas masih berjalan; tampilkan catatan, bukan kosong.
  // Waktu habis tetapi log penutup belum terbaca: jangan tiba-tiba kosong.
  if (awaitingLog && !state.waiting && row?.status === "processing") return <Note>{SECURITY_CODE_EXPIRED_TEXT}</Note>;
  // Kasus 3: tugas aktif. Ekspresi `rerunStarted ? <Note .../> : null` = catatan hijau bila ini hasil rerun dari sini, kalau tidak null.
  if (active) return rerunStarted ? <Note tone="started">{CODE_RERUN_STARTED_TEXT}</Note> : null;
  // Kasus 4: percobaan terakhir "ready" dengan reason code_timeout atau code_rejected (3 kode ditolak situs), dan tidak ada
  // pertanyaan yang belum dijawab. Tampilkan langkah "Perlu dicek" dan tombol jalankan ulang. Fragment <>...</> membungkus
  // dua elemen tanpa menambah elemen HTML.
  // Tombol memanggil onStarted: set rerunStarted lalu onRerun(approvalId) ke induk (approvals.tsx menandai kartu "pending" dan polling).
  // Pertanyaan yang belum dijawab punya tombol jalankan ulang sendiri (AgentQuestions).
  if (isCodeTimeout(row) && questionsToAnswer(row).length === 0) {
    // Mulai mengembalikan tampilan (JSX).
    return (
      // Fragment: pembungkus tanpa elemen HTML.
      <>
        {/* Komponen NeedsCheckSteps. */}
        <NeedsCheckSteps />
        {/* Komponen RerunButton. */}
        <RerunButton
          // ID persetujuan.
          approvalId={approvalId}
          // Saat agen dimulai ulang:
          onStarted={() => {
            // Tandai sudah dimulai.
            setRerunStarted(true);
            // Beri tahu induk.
            onRerun(approvalId);
          }}
        />
      </>
    );
  }
  return null; // tidak ada yang perlu ditampilkan
}

/**
 * Kotak kuning berisi judul dan daftar langkah (NEEDS_CHECK_HEADING dan NEEDS_CHECK_STEPS dari src/lib/needsCheck.ts).
 * Komponen tanpa props dan tanpa state: murni tampilan. `<ol>` dengan list-decimal = daftar bernomor; setiap `<li>`
 * memakai `key={i}` (indeks) karena daftarnya tetap dan tidak berubah urutan.
 * Kalau diubah: mengganti teks langkah dilakukan di needsCheck.ts, bukan di sini.
 */
/** Langkah berikutnya untuk lamaran "Perlu dicek": email, kode di halaman situs, lalu kirim sendiri (lib/needsCheck.ts). */
function NeedsCheckSteps() {
  // Mulai mengembalikan tampilan (JSX).
  return (
    // Wadah (penanda tes needs-check-steps; kelas Tailwind).
    <div data-testid="needs-check-steps" className="mt-3 rounded-xl border-2 border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
      {/* Judul kotak. */}
      <p className="font-semibold">{NEEDS_CHECK_HEADING}</p>
      {/* Daftar langkah bernomor. */}
      <ol className="mt-1.5 list-decimal space-y-0.5 pl-5 leading-relaxed">
        {/* Satu butir per langkah. */}
        {NEEDS_CHECK_STEPS.map((step, i) => (
          // Butir daftar (key unik untuk React).
          <li key={i}>{step}</li>
        ))}
      </ol>
    </div>
  );
}

/**
 * Kotak catatan satu baris. `children` = isi yang dibungkus (teks di antara <Note> dan </Note>); `React.ReactNode` =
 * tipe apa pun yang bisa dirender React. Prop `tone` bertipe union literal "info" | "started": "info" = kuning (menunggu),
 * "started" = hijau (agen berjalan lagi); bawaannya "info". `role="status"` membuat pembaca layar mengumumkan perubahannya.
 * Nada dipetakan ke kelas Tailwind lewat variabel `cls`, ikonnya ikut berganti (centang atau jam).
 */
function Note({ children, tone = "info" }: { children: React.ReactNode; tone?: "info" | "started" }) {
  const cls = tone === "started" ? "border-green-300 bg-green-50 text-green-900" : "border-amber-300 bg-amber-50 text-amber-900"; // kelas warna sesuai nada: hijau untuk "dijalankan", kuning untuk info
  // Mulai mengembalikan tampilan (JSX).
  return (
    // Wadah (pesan status (role status); kelas Tailwind).
    <div role="status" className={`mt-3 flex items-center gap-1.5 rounded-xl border-2 px-3 py-2.5 text-xs font-semibold ${cls}`}>
      {/* Ikon sesuai nada. */}
      {tone === "started" ? <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" /> : <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />}
      {/* Teks catatan dari pemanggil. */}
      {children}
    </div>
  );
}

/**
 * Tombol "Jalankan agen lagi": mengantre ulang tugas apply untuk persetujuan ini agar situs lowongan mengirim kode baru.
 *
 * @param approvalId  id persetujuan yang dijalankan ulang.
 * @param onStarted   dipanggil bila backend menerima (sukses).
 *
 * Langkah run(): (1) bila busy sudah true, keluar (cegah klik ganda); (2) busy true, error ""; (3) rerunApproval(id)
 * -> POST /api/approvals/:id/rerun; (4) galat -> pesan describeRerunError, busy false, berhenti; (5) sukses -> onStarted().
 * Catatan: pada sukses, busy SENGAJA tidak dikembalikan ke false. Setelah onStarted induk menggambar ulang dan komponen ini
 * biasanya hilang (tugas aktif -> kasus 3 di AgentSecurityCode), jadi tombol tetap "Menjalankan agen..." sampai itu terjadi.
 *
 * Kalau diubah: menaruh setBusy(false) setelah onStarted() membuat tombol bisa diklik lagi sesaat sebelum hilang (risiko tugas ganda).
 */
function RerunButton({ approvalId, onStarted }: { approvalId: string; onStarted: () => void }) {
  // busy : permintaan rerun sedang berjalan (tombol mati, spinner tampil). error : pesan galat rerun ("" = tidak ada).
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(""); // pesan galat tombol jalankan ulang

  // Deklarasi `async function` di dalam komponen: dibuat ulang tiap render, tidak masalah karena murah. `await` menunggu Promise
  // dari panggilan jaringan; `try/catch` menangkap galatnya.
  async function run() {
    if (busy) return; // cegah klik ganda
    setBusy(true); // tandai sibuk
    setError(""); // hapus galat lama
    try { // antre ulang agen bisa gagal
      await rerunApproval(approvalId); // POST /api/approvals/:id/rerun lewat rerunApproval (src/services/formAnswerService.ts)
    } catch (err) { // galat dari backend atau jaringan
      setError(describeRerunError(err)); // tampilkan pesan Indonesia
      setBusy(false); // lepas penanda sibuk
      return; // berhenti
    }
    onStarted(); // beri tahu induk bahwa agen dijalankan lagi
  }

  // Mulai mengembalikan tampilan (JSX).
  return (
    // Wadah (kelas Tailwind).
    <div className="mt-3">
      {/* tombol jalankan ulang agen; onClick=run; mati saat sibuk */}
      <button type="button" onClick={run} disabled={busy} aria-busy={busy} className={BUTTON_CLASS}>
        {/* spinner saat sibuk */}
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {/* teks tombol sesuai keadaan */}
        {busy ? CODE_RERUN_BUSY_LABEL : CODE_RERUN_LABEL}
      </button>
      {/* galat, hanya bila ada */}
      {error && (
        // Paragraf (pesan galat atau peringatan (role alert); kelas Tailwind).
        <p role="alert" className="mt-2 rounded-lg border-2 border-red-100 bg-red-50 p-2 text-xs text-red-700">
          {/* isi galat */}
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Form kode keamanan: hitung mundur, kolom isian, validasi langsung, tempel yang dirapikan, dan tombol kirim.
 *
 * @param queueJobId   id tugas antrean agen yang sedang menunggu (dikirim ke backend sebagai queue_job_id).
 * @param secondsLeft  sisa detik menunggu (dari awaitingCodeState); ditampilkan sebagai "mm:ss".
 * @param codeLength   panjang kode bila worker tahu (log details.code_length), atau null.
 * @param onSent       dipanggil sesudah backend menerima kode.
 *
 * Tiga keadaan yang digambar: (a) form normal; (b) `forwarded` true -> teks "Kode diteruskan. Agen sedang mengirim lamaran."
 * dengan spinner (form dan kolom hilang); (c) galat di bawah kolom (error server) atau pesan validasi (showCheck).
 *
 * Keamanan: kode tidak dimasukkan ke localStorage, URL, atau log; hanya ada di state `value` dan di body POST.
 * Kalau diubah: bila `setValue("")` di submit() dihapus, kode tetap berada di memori komponen setelah terkirim (kecil risikonya karena
 * form diganti teks "diteruskan", tetapi bertentangan dengan janji "dihapus setelah dipakai" pada teks SECURITY_CODE_INTRO).
 */
function CodeForm({
  queueJobId, // id tugas antrean yang menunggu kode
  secondsLeft, // sisa detik sebelum kode kedaluwarsa
  codeLength, // panjang kode yang diharapkan (null bila tidak diketahui)
  onSent, // callback sesudah kode terkirim
// Penutup destruktur parameter; lanjut ke tipe props.
}: {
  queueJobId: string; // tipe id tugas antrean
  secondsLeft: number; // tipe sisa detik
  codeLength: number | null; // tipe panjang kode
  onSent: () => void; // tipe callback
// Penutup tipe props dan awal isi fungsi.
}) {
  // Tiga id turunan dipakai menghubungkan elemen untuk pembaca layar: label<->input (htmlFor/id), input->pesan galat (aria-describedby),
  // section->judul (aria-labelledby).
  const uid = useId();
  const inputId = `${uid}-code`; // id kolom kode
  const errId = `${uid}-err`; // id pesan galat
  const headingId = `${uid}-heading`; // id judul
  // ---- State form ----
  // value     : isi kolom kode (komponen "terkendali": React yang memegang nilainya, bukan DOM).
  const [value, setValue] = useState("");
  // touched   : kolom pernah ditinggalkan (blur) atau pengguna sudah mencoba kirim; sebelum itu pesan validasi tidak dimunculkan
  //             agar pengguna tidak langsung ditegur saat baru mulai mengetik.
  const [touched, setTouched] = useState(false);
  // busy      : permintaan kirim kode sedang berjalan.
  const [busy, setBusy] = useState(false);
  // error     : pesan galat dari backend atau jaringan ("" = tidak ada).
  const [error, setError] = useState("");
  // forwarded : backend sudah menerima kode; tampilan berganti ke teks "Kode diteruskan".
  const [forwarded, setForwarded] = useState(false);
  // check = { ok, code, message }. `code` = nilai yang sudah dirapikan (spasi dan tanda hubung dibuang). ok true bila 4-12 huruf/angka
  // (dan tepat codeLength karakter bila diketahui). Dihitung ulang tiap render, jadi tombol kirim langsung aktif/mati saat mengetik.
  const check = validateCode(value, codeLength); // hasil validasi: { ok, code } atau { ok:false, message }
  // showCheck : tampilkan pesan validasi merah hanya bila sudah "touched", kolom tidak kosong, dan tidak valid.
  // Dipakai juga untuk atribut aria-invalid dan aria-describedby di input.
  const showCheck = touched && value.length > 0 && !check.ok;

  /**
   * Handler pengiriman form (dipasang lewat onSubmit di <form>).
   *
   * Langkah: (1) e.preventDefault() mencegah browser mengirim form secara klasik (yang memuat ulang halaman);
   * (2) bila busy, keluar; (3) bila kode tidak valid, tandai touched agar pesan muncul lalu berhenti; (4) busy true, error "";
   * (5) automationApi.submitSecurityCode(queueJobId, check.code) -> POST /api/agent/security-code; (6) bila jawaban bukan
   * persis { accepted: true } (codeAccepted false) lempar Error("not_accepted") agar jatuh ke catch; (7) catch: tampilkan pesan
   * describeSecurityCodeError, busy false, berhenti; (8) sukses: kosongkan kolom, busy false, forwarded true, panggil onSent().
   *
   * Yang dikirim adalah `check.code` (sudah dirapikan), bukan teks mentah di kolom.
   *
   * Catatan perilaku: Error("not_accepted") tidak punya status HTTP, sehingga describeSecurityCodeError menjatuhkannya ke pesan
   * "Server belum bisa dihubungi" (kasus status undefined). Jawaban 200 yang tidak accepted jarang terjadi, tetapi pesannya kurang tepat.
   *
   * Kalau diubah: menghapus pengecekan `if (!check.ok)` mengirim kode tidak valid ke backend (backend tetap menolak dengan 400);
   * mengubah check.code menjadi value mengirim spasi/tanda hubung apa adanya.
   */
  async function submit(e: FormEvent) {
    e.preventDefault(); // cegah reload halaman
    if (busy) return; // cegah kirim ganda
    if (!check.ok) { // kode tidak sah
      setTouched(true); // tampilkan galat validasi
      return; // berhenti
    }
    setBusy(true); // tandai sedang mengirim
    setError(""); // hapus galat lama
    try { // pengiriman bisa gagal
      // Backend meneruskan kode ke worker. Respons sukses = { accepted: true }. Galat HTTP (400, 401, 404, 409, 429, 503) dilempar
      // sebagai ApiError oleh apiFetch dan ditangkap oleh catch di bawah.
      const res = await automationApi.submitSecurityCode(queueJobId, check.code);
      if (!codeAccepted(res)) throw new Error("not_accepted"); // jawaban tidak menyatakan diterima: lempar galat
    // Gagal.
    } catch (err) {
      setError(describeSecurityCodeError(err)); // tampilkan pesan Indonesia
      setBusy(false); // lepas penanda sibuk
      return; // berhenti, kolom tetap terisi
    }
    // Backend menerima kode: kosongkan kolomnya. Kode tidak disimpan di mana pun.
    setValue("");
    setBusy(false); // lepas penanda sibuk
    setForwarded(true); // tampilkan "kode diteruskan ke agen"
    onSent(); // beri tahu induk agar menyegarkan status
  }

  /**
   * Handler onPaste: merapikan teks yang ditempel dari email (misalnya "AB12 CD34" atau "AB12-CD34").
   *
   * Langkah: ambil teks clipboard; bila kosong biarkan perilaku bawaan browser; selain itu e.preventDefault() menggagalkan
   * tempel bawaan, lalu setValue(normaliseCode(text).slice(0, CODE_MAX_LENGTH)) mengisi kolom dengan teks tanpa spasi/strip dan
   * dipotong maksimum 12 karakter; error dikosongkan.
   *
   * Kalau diubah: tanpa preventDefault, teks mentah tertempel dua kali (bawaan browser dan setValue); tanpa slice, kode lebih
   * dari 12 karakter bisa masuk lewat tempelan meski atribut maxLength membatasi ketikan.
   */
  // Tempelan dari email sering berisi spasi atau tanda hubung ("AB12 CD34"): rapikan dulu supaya muat.
  function paste(e: ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData("text"); // ambil teks dari papan klip
    if (!text) return; // papan klip kosong: biarkan bawaan
    e.preventDefault(); // cegah tempel bawaan agar teks bisa dirapikan dulu
    setValue(normaliseCode(text).slice(0, CODE_MAX_LENGTH)); // rapikan kode (spasi dibuang) dan potong sesuai panjang maksimum
    setError(""); // hapus galat lama
  }

  // ---- Struktur JSX CodeForm ----
  // <section> berlabel judul (aria-labelledby) berisi: baris atas (judul dengan ikon kunci + lencana hitung mundur role="timer"),
  // paragraf pengantar SECURITY_CODE_INTRO, lalu cabang `forwarded ? teks "diteruskan" : <form>`.
  // <form onSubmit={submit} noValidate>: noValidate mematikan validasi bawaan browser karena validasi dilakukan sendiri (validateCode).
  // Di dalamnya: label + elemen input (type text, autoComplete="one-time-code" agar browser/ponsel menawarkan kode dari email atau SMS,
  // autoCorrect/autoCapitalize/spellCheck dimatikan karena kode bukan kata, maxLength 12, disabled saat busy), pesan validasi
  // (showCheck), kotak galat server (error), tombol submit (disabled bila busy atau tidak valid), dan petunjuk validasi
  // cadangan yang tampil bila pesan merah belum tampil tetapi kode belum valid.
  // onChange mengosongkan error lama begitu pengguna mengetik lagi; onBlur menandai touched.
  return (
    // Bagian halaman (kelas Tailwind).
    <section aria-labelledby={headingId} className="mt-3 rounded-xl border-2 border-black/[8%] bg-white px-3 py-2.5">
      {/* Baris judul dan hitung mundur. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Judul dengan ikon kunci. */}
        <h4 id={headingId} className="inline-flex items-center gap-2 text-xs font-semibold">
          {/* Ikon kunci dan teks judul. */}
          <KeyRound className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" /> {SECURITY_CODE_HEADING}
        </h4>
        {/* Hitung mundur sisa waktu; role timer dibacakan pembaca layar. */}
        <span
          // Atribut aksesibilitas untuk pembaca layar.
          role="timer"
          // Label untuk pembaca layar.
          aria-label={`Sisa waktu ${formatCountdown(secondsLeft)}`}
          // Kelas tampilan (Tailwind CSS).
          className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2.5 py-1 text-xs font-semibold tabular-nums text-amber-900"
        >
          {/* Ikon jam dan sisa waktu. */}
          <Clock className="h-3.5 w-3.5" aria-hidden="true" /> {formatCountdown(secondsLeft)}
        </span>
      </div>
      {/* Pengantar kode keamanan. */}
      <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">{SECURITY_CODE_INTRO}</p>

      {/* Bila kode sudah diteruskan tampil status; selain itu form kode. */}
      {forwarded ? (
        // Paragraf (pesan status (role status); kelas Tailwind).
        <p role="status" className="mt-3 flex items-center gap-1.5 rounded-lg border-2 border-green-300 bg-green-50 px-3 py-2.5 text-xs font-semibold text-green-900">
          {/* Spinner dan teks "kode diteruskan". */}
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" /> {SECURITY_CODE_FORWARDED_TEXT}
        </p>
      // Cabang kalau kondisi di atas salah.
      ) : (
        // Komponen form (kelas Tailwind).
        <form onSubmit={submit} noValidate className="mt-3 space-y-3">
          {/* Satu kolom kode. */}
          <div>
            {/* Label kolom kode. */}
            <label htmlFor={inputId} className="block text-xs font-semibold leading-snug">{SECURITY_CODE_LABEL}</label>
            {/* Input kode: autoComplete one-time-code membantu pengisian dari SMS atau email; onPaste merapikan tempelan; onBlur menandai sudah disentuh agar galat baru tampil. */}
            <input
              // ID elemen (dipakai label atau aria).
              id={inputId}
              // Jenis input: text.
              type="text"
              // Mode papan ketik teks.
              inputMode="text"
              // Petunjuk kode sekali pakai untuk browser.
              autoComplete="one-time-code"
              // Matikan koreksi otomatis.
              autoCorrect="off"
              // Tanpa huruf kapital otomatis.
              autoCapitalize="none"
              // Matikan pemeriksa ejaan.
              spellCheck={false}
              // Batas atribut input.
              maxLength={CODE_MAX_LENGTH}
              // Nilai terkendali dari state: value.
              value={value}
              // Mati bila: busy.
              disabled={busy}
              // Teks petunjuk saat kosong.
              placeholder={codePlaceholder(codeLength)}
              // Saat isian berubah:
              onChange={(e) => {
                // Simpan nilai.
                setValue(e.target.value);
                // Hapus galat lama.
                if (error) setError("");
              }}
              // Saat tempel: tangani lewat fungsi paste.
              onPaste={paste}
              // Saat kehilangan fokus: tandai sudah disentuh.
              onBlur={() => setTouched(true)}
              // Atribut aksesibilitas untuk pembaca layar.
              aria-invalid={showCheck}
              // Atribut aksesibilitas untuk pembaca layar.
              aria-describedby={showCheck ? errId : undefined}
              // Kelas tampilan (Tailwind CSS).
              className={`${INPUT_CLASS} min-h-11`}
            />
            {/* Pesan validasi kode, hanya bila sudah disentuh dan tidak sah. */}
            {showCheck && (
              // Paragraf (kelas Tailwind).
              <p id={errId} className="mt-1 flex items-center gap-1 text-xs text-red-600">
                {/* Ikon dan pesan. */}
                <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" /> {check.message}
              </p>
            )}
          </div>

          {/* Galat pengiriman, hanya bila ada. */}
          {error && (
            // Paragraf (pesan galat atau peringatan (role alert); kelas Tailwind).
            <p role="alert" className="rounded-lg border-2 border-red-100 bg-red-50 p-2 text-xs text-red-700">
              {/* Isi galat. */}
              {error}
            </p>
          )}

          {/* Tombol kirim kode: mati saat proses atau kode tidak sah. */}
          <button type="submit" disabled={busy || !check.ok} aria-busy={busy} className={BUTTON_CLASS}>
            {/* Spinner saat proses. */}
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {/* Teks tombol sesuai keadaan. */}
            {busy ? SECURITY_CODE_SENDING_LABEL : SECURITY_CODE_SEND_LABEL}
          </button>
          {/* Petunjuk bila kode belum sah tetapi belum ditandai sebagai galat. */}
          {!busy && !check.ok && !showCheck && value.length > 0 && (
            // Paragraf (kelas Tailwind).
            <p className="text-xs text-muted-foreground">{check.message}</p>
          )}
        </form>
      )}
    </section>
  );
}

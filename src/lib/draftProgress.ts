/**
 * ============================================================================================================
 * draftProgress.ts  (src/lib/draftProgress.ts)
 * ============================================================================================================
 *
 * PERAN FILE
 * Mengatur sisi "menunggu" saat AI menyusun draf lamaran: (1) teks kemajuan ("Menyusun draf... 20 detik") dan petunjuk
 * "layanan lambat" yang berubah menurut lama menunggu, (2) batas waktu di sisi browser (40 detik) supaya pengguna tidak
 * menunggu tanpa kepastian, dan (3) penerjemah galat dari Edge Function menjadi pesan Indonesia yang ramah.
 * Tidak ada state di sini: lamanya menunggu dihitung oleh komponen pemanggil, file ini hanya mengubah angka detik menjadi teks.
 *
 * POSISI DI ALUR APPLIFY
 * Pengguna menekan "Lamar dengan AI" -> src/services/aiApplicationService.ts memanggil Edge Function generate-application
 * (supabase/functions/generate-application/index.ts) lewat invokeWithDraftTimeout() -> sementara menunggu, jendela
 * src/components/AIApplyModal.tsx (state `generatingElapsed`) menampilkan draftProgressText() dan draftWaitHint().
 * Anggaran waktu server ada di supabase/functions/_shared/providers.ts (34 detik); browser menyerah di 40 detik.
 * Tes: tests/draftProgress.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Mirip pengaturan `timeout` pada HTTP client Laravel (`Http::timeout(40)->post(...)`) ditambah blok try/catch yang mengubah
 * exception menjadi pesan flash. Bedanya, di sini batas waktu dipasang di browser, bukan di server PHP.
 *
 * DAFTAR ISI
 * - DRAFT_CLIENT_TIMEOUT_MS      : batas tunggu browser (40.000 ms).
 * - DRAFT_TIMEOUT_MESSAGE        : pesan saat browser yang menyerah lebih dulu.
 * - SLOW_HINT_AFTER_SECONDS      : detik ke-15, saat petunjuk "lambat" muncul.
 * - LIMIT_SECONDS                : batas tunggu dalam detik (turunan, pribadi).
 * - wholeSeconds(n)              : bulatkan detik tunggu ke bilangan bulat aman.
 * - draftStage(n)                : label tahap singkat menurut lama menunggu.
 * - draftProgressText(n)         : kalimat kemajuan lengkap.
 * - draftWaitHint(n)             : petunjuk di bawah penghitung.
 * - isClientTimeout(err)         : galat ini akibat batas waktu browser?
 * - DraftInvokeError             : bentuk galat dari supabase.functions.invoke.
 * - draftErrorMessage(err)       : galat -> pesan teks.
 * - invokeWithDraftTimeout(...)  : panggil Edge Function dengan batas waktu; lempar Error bila gagal.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kenapa batas browser (40 detik) lebih besar daripada anggaran server (34 detik)?
 * J: Supaya jawaban galat dari server (yang lebih informatif) sampai lebih dulu. Selisihnya memberi ruang untuk membaca
 *    profil dan menyimpan draf. Bila terbalik, browser akan menyerah dengan pesan generik padahal server sebentar lagi menjawab.
 * T: Bagaimana membedakan batas waktu dari internet putus?
 * J: Keduanya berbentuk FunctionsFetchError di supabase-js. Bedanya ada di `context`: batas waktu = AbortError atau TimeoutError;
 *    internet putus = TypeError. isClientTimeout memeriksa itu.
 * T: Apakah kuota terpotong bila draf gagal?
 * J: Tidak. Kuota baru terpakai bila draf jadi (teks petunjuk menyatakan itu; pemotongannya terjadi di Edge Function).
 */

/**
 * Kemajuan dan batas waktu pembuatan draf di jendela "Lamar dengan AI".
 *
 * Edge Function `generate-application` mencoba beberapa model berurutan. Dulu rantainya tidak punya batas total,
 * jadi draf yang gagal baru melapor sesudah sekitar 55 detik tanpa tanda apa pun (uji E2E klik 20 November 2026,
 * temuan 13). Kini server berhenti sesudah anggaran waktunya (DEFAULT_AI_TOTAL_BUDGET_MS di
 * supabase/functions/_shared/providers.ts, 34 detik) dan browser menyerah sedikit sesudahnya, jadi pesan gagal
 * dan tombol "Coba lagi" muncul sekitar 35 sampai 40 detik. Selama menunggu, jendela menampilkan detik berjalan.
 *
 * Fungsi murni tanpa impor, supaya bisa dites dengan `node --test`.
 */

// Pemisah angka `40_000` (garis bawah) hanya untuk keterbacaan: nilainya 40000 milidetik = 40 detik.
// Kalau diubah: menurunkannya di bawah anggaran server (34 detik) membuat browser menyerah sebelum server sempat membalas, dan
// pesan galat server tidak pernah tampil. Menaikkannya memperpanjang waktu tunggu sebelum tombol "Coba lagi" muncul.
// Nilai ini juga menentukan LIMIT_SECONDS dan tahap tampilan di draftStage dan draftWaitHint.
/**
 * Browser berhenti menunggu Edge Function sesudah ini. Harus lebih besar dari anggaran server ditambah waktu
 * membaca profil dan menyimpan draf, supaya jawaban galat dari server tiba lebih dulu (dijaga oleh tes).
 */
export const DRAFT_CLIENT_TIMEOUT_MS = 40_000;

// Pesan siap tampil untuk pengguna (bahasa Indonesia, tanpa istilah teknis). Kalau diubah: hanya teks yang berubah, dan
// tes draftProgress memeriksa bahwa pesannya sama dengan padanan di describeError().
/** Sama dengan pesan describeError() untuk "AI generation failed", dipakai saat browser yang menyerah lebih dulu. */
export const DRAFT_TIMEOUT_MESSAGE = "Layanan AI sedang sibuk atau tidak menjawab. Coba lagi beberapa menit lagi.";

// Kalau diubah: angka ini dipakai di dua tempat, yaitu draftWaitHint (kapan petunjuk muncul) dan draftStage (batas tahap
// kedua, dihitung SLOW_HINT_AFTER_SECONDS + 10). Mengubahnya menggeser keduanya.
/** Detik sampai petunjuk tambahan "layanan lambat" muncul. */
export const SLOW_HINT_AFTER_SECONDS = 15;

// Batas tunggu dalam detik (40_000 ms dibagi 1000 = 40, dibulatkan). Dipakai sebagai batas atas tahap di draftStage dan
// draftWaitHint. Tidak diekspor: pemanggil luar memakai DRAFT_CLIENT_TIMEOUT_MS bila perlu.
const LIMIT_SECONDS = Math.round(DRAFT_CLIENT_TIMEOUT_MS / 1000);

/**
 * wholeSeconds: merapikan lama menunggu menjadi bilangan bulat aman.
 * Parameter: elapsedSeconds (number, boleh pecahan, NaN, atau minus). Nilai kembali: bilangan bulat >= 0.
 * Langkah kerja: bila angka terbatas (bukan NaN atau Infinity) dan positif -> dibulatkan ke bawah (Math.floor); selain itu 0.
 * Kasus tepi: 12.9 menjadi 12; -5, NaN, dan Infinity menjadi 0. Efek samping: tidak ada.
 * Kalau diubah: Math.floor diganti Math.round membuat tahap pindah setengah detik lebih cepat dari angka yang tampil.
 */
function wholeSeconds(elapsedSeconds: number): number {
  // Detik bulat tidak negatif; nilai tidak valid menjadi 0.
  return Number.isFinite(elapsedSeconds) && elapsedSeconds > 0 ? Math.floor(elapsedSeconds) : 0;
}

/**
 * draftStage: label tahap singkat menurut lama menunggu (server tidak melaporkan tahap sebenarnya, jadi ini perkiraan murni).
 *
 * Parameter: elapsedSeconds = detik sejak draf diminta. Nilai kembali: salah satu dari empat teks.
 * Langkah kerja (batas tahap, s = detik bulat):
 *   s < 12                         -> "Menyusun draf"
 *   12 <= s < 25 (15 + 10)         -> "Masih menyusun draf"
 *   25 <= s < 40 (LIMIT_SECONDS)   -> "Menunggu layanan AI menjawab"
 *   s >= 40                        -> "Menunggu jawaban terakhir"
 * Efek samping: tidak ada. Kalau diubah: angka 12 adalah angka tertanam (bukan konstanta bernama); mengubahnya hanya mengubah
 * kapan label berganti. Tahap ketiga bergantung pada SLOW_HINT_AFTER_SECONDS + 10, jadi mengubah SLOW_HINT_AFTER_SECONDS ikut menggeser batas itu.
 */
/** Tahap singkat menurut lama menunggu. Server tidak melaporkan tahapnya, jadi hanya lamanya yang dipakai. */
export function draftStage(elapsedSeconds: number): string {
  // Detik bulat.
  const s = wholeSeconds(elapsedSeconds);
  // Di bawah 12 detik: "Menyusun draf".
  if (s < 12) return "Menyusun draf";
  // Sampai ambang petunjuk lambat ditambah 10 detik: "Masih menyusun draf".
  if (s < SLOW_HINT_AFTER_SECONDS + 10) return "Masih menyusun draf";
  // Sampai batas waktu klien: "Menunggu layanan AI menjawab".
  if (s < LIMIT_SECONDS) return "Menunggu layanan AI menjawab";
  // Selain itu: "Menunggu jawaban terakhir".
  return "Menunggu jawaban terakhir";
}

/**
 * draftProgressText: kalimat kemajuan lengkap untuk satu kali tampil, mis. "Menyusun draf... 20 detik" atau
 * "Menunggu jawaban terakhir... 41 detik". Dipakai di AIApplyModal.tsx dan dihitung ulang tiap detik oleh komponen itu
 * (state generatingElapsed). Parameter: detik tunggu. Nilai kembali: string. Efek samping: tidak ada.
 * Kalau diubah: tanda "..." dan kata "detik" hanya tampilan; tes draftProgress memeriksa bentuk kalimatnya.
 */
/** "Menyusun draf... 20 detik" */
export function draftProgressText(elapsedSeconds: number): string {
  // Teks progres: tahap, titik-titik, lalu detik berjalan.
  return `${draftStage(elapsedSeconds)}... ${wholeSeconds(elapsedSeconds)} detik`;
}

/**
 * draftWaitHint: petunjuk tambahan di bawah penghitung detik.
 *
 * Parameter: detik tunggu. Nilai kembali: string; "" artinya tidak ada petunjuk (pemanggil memakai `&&`, jadi kotaknya tidak tampil).
 * Langkah kerja: (1) s < 15 -> "" ; (2) s >= 40 -> pemberitahuan bahwa pilihan coba lagi sebentar lagi muncul; (3) 15 <= s < 40
 * -> "layanan lebih lambat" beserta sisa detik (40 - s). Dua kalimat terakhir menegaskan kuota baru terpakai bila draf jadi.
 * Efek samping: tidak ada. Kalau diubah: bila batas `s >= LIMIT_SECONDS` dihapus, sisa detik bisa bernilai 0 atau minus di layar.
 */
/** Petunjuk di bawah penghitung: kosong sebelum 15 detik, lalu sisa waktu tunggu dan kabar soal kuota. */
export function draftWaitHint(elapsedSeconds: number): string {
  // Detik bulat.
  const s = wholeSeconds(elapsedSeconds);
  // Belum terlalu lama: tanpa petunjuk.
  if (s < SLOW_HINT_AFTER_SECONDS) return "";
  // Sudah mencapai batas: petunjuk bahwa pilihan coba lagi akan muncul.
  if (s >= LIMIT_SECONDS) return "Sebentar lagi muncul pilihan coba lagi bila belum ada jawaban. Kuota baru terpakai bila draf jadi.";
  // Di antaranya: petunjuk lambat dengan sisa waktu.
  return `Layanan AI lebih lambat dari biasanya. Bila belum menjawab dalam sekitar ${LIMIT_SECONDS - s} detik, kamu bisa mencoba lagi. Kuota baru terpakai bila draf jadi.`;
}

/**
 * isClientTimeout: apakah galat ini terjadi karena browser sendiri yang berhenti menunggu (batas waktu klien)?
 *
 * Parameter: err bertipe `unknown` (galat bisa berbentuk apa saja; harus diperiksa dulu). Nilai kembali: boolean.
 * Langkah kerja: (1) bukan objek atau null -> false; (2) `as { name?: unknown; context?: unknown }` = type assertion,
 * "perlakukan sebagai objek yang mungkin punya name dan context"; (3) nama harus "FunctionsFetchError" (galat jaringan dari supabase-js);
 * (4) lihat `context`, yaitu galat asli dari fetch: AbortError atau TimeoutError berarti batas waktu, TypeError berarti jaringan putus.
 * Efek samping: tidak ada. Kalau diubah: bila pemeriksaan context dilepas, internet putus ikut dilaporkan "layanan sibuk",
 * padahal masalahnya di sisi pengguna.
 */
/**
 * true bila supabase-js menyerah karena `timeout` habis: FunctionsFetchError yang konteksnya AbortError atau
 * TimeoutError. Putusnya jaringan juga FunctionsFetchError, tetapi konteksnya TypeError, jadi bukan ini.
 */
export function isClientTimeout(err: unknown): boolean {
  // Bukan objek: bukan timeout.
  if (typeof err !== "object" || err === null) return false;
  // Bentuk galat yang diperiksa: name dan context.
  const e = err as { name?: unknown; context?: unknown };
  // Hanya galat FunctionsFetchError (pemanggilan Edge Function Supabase) yang dicek.
  if (e.name !== "FunctionsFetchError") return false;
  // `| null | undefined` ditulis agar `ctx?.name` di bawah sah (optional chaining aman bila context kosong).
  const ctx = e.context as { name?: unknown } | null | undefined;
  // Timeout bila konteksnya AbortError atau TimeoutError.
  return ctx?.name === "AbortError" || ctx?.name === "TimeoutError";
}

/** Bentuk galat dari `supabase.functions.invoke` yang dibaca di sini: nama, pesan, dan konteks (Response atau galat fetch). */
export interface DraftInvokeError {
  name?: unknown; // nama galat
  message?: string; // pesan galat
  // `any` sengaja: context bisa berupa objek Response (punya .json()) atau galat fetch, dan bentuknya tidak dijamin tipe.
  context?: any; // respons asli (isinya bisa dibaca)
}

/**
 * draftErrorMessage: mengubah galat pemanggilan Edge Function menjadi satu pesan teks untuk pengguna.
 *
 * Parameter: error (DraftInvokeError). Nilai kembali: Promise<string> (async karena membaca badan jawaban butuh menunggu).
 * Langkah kerja
 * 1. Batas waktu browser -> DRAFT_TIMEOUT_MESSAGE.
 * 2. Mulai dari `error.message` (atau "").
 * 3. Coba baca badan jawaban server sebagai JSON; bila ada field `error`, pakai itu sebagai pesan (lebih spesifik, mis.
 *    kuota habis).
 * 4. Badan bukan JSON atau tidak bisa dibaca -> blok catch menelan galatnya dan pesan awal tetap dipakai.
 * Kasus tepi: `error.context?.json?.()` memakai optional chaining pada pemanggilan fungsi (`?.()`): bila context kosong atau
 * tidak punya json(), hasilnya undefined tanpa galat. Efek samping: membaca badan Response (satu kali; badan hanya bisa dibaca sekali).
 * Kalau diubah: bila blok try dibuang, galat parsing JSON melempar keluar dan pengguna melihat pesan teknis, bukan pesan server.
 */
/**
 * Pesan untuk galat pemanggilan Edge Function. Browser yang menyerah lebih dulu memakai DRAFT_TIMEOUT_MESSAGE;
 * selain itu pesan asli dari badan jawaban server (`{ error }`) bila terbaca, kalau tidak pesan galatnya.
 */
export async function draftErrorMessage(error: DraftInvokeError): Promise<string> {
  // Timeout klien: pesan khusus.
  if (isClientTimeout(error)) return DRAFT_TIMEOUT_MESSAGE;
  // supabase-js membungkus jawaban non-2xx; coba tampilkan pesan server yang sebenarnya
  let msg = error.message ?? "";
  try { // membaca isi respons bisa gagal
    // Coba baca isi JSON respons server.
    const ctx = await error.context?.json?.();
    // Bila ada pesan galat dari server, pakai itu.
    if (ctx?.error) msg = ctx.error;
  } catch { // isi bukan JSON
    /* badan jawaban bukan JSON: pakai pesan galat */
  }
  // Kembalikan pesan.
  return msg;
}

/**
 * invokeWithDraftTimeout: pembungkus panggilan Edge Function agar galat apa pun berubah menjadi `Error` berpesan Indonesia.
 *
 * Generic `<T>`: T = tipe data yang dikembalikan Edge Function; diisi pemanggil (di aiApplicationService.ts dibiarkan
 * disimpulkan lalu di-cast). `PromiseLike` = apa pun yang punya .then(), termasuk Promise biasa dan builder supabase-js.
 * Parameter
 * - invoke: fungsi pemanggil yang menerima batas waktu (ms) dan mengembalikan `{ data, error }` ala supabase-js.
 * - timeoutMs: batas tunggu; bawaan DRAFT_CLIENT_TIMEOUT_MS (parameter bernilai bawaan, jadi boleh tidak diisi).
 * Nilai kembali: Promise<T | null> (data, atau null bila server mengembalikan data kosong).
 * Langkah kerja: (1) jalankan invoke(timeoutMs) dan tunggu; (2) bila ada `error`, lempar Error dengan pesan dari
 * draftErrorMessage; (3) bila tidak, kembalikan data.
 * Efek samping: memanggil jaringan (lewat fungsi invoke yang dititipkan). Melempar Error; pemanggil (AIApplyModal)
 * menangkapnya dan menampilkan pesan plus tombol "Coba lagi".
 * Kalau diubah: bila `throw` diganti `return null`, galat tersembunyi dan modal terlihat berhasil tanpa draf.
 */
/**
 * Memanggil Edge Function dengan batas waktu klien. `invoke` menerima batas waktunya dan mengembalikan
 * `{ data, error }` seperti supabase-js. Galat (termasuk batas waktu) dilempar sebagai Error berpesan Indonesia
 * yang ditampilkan jendela "Lamar dengan AI" bersama tombol "Coba lagi"; panggilan berikutnya tidak membawa sisa
 * keadaan dari yang gagal.
 */
export async function invokeWithDraftTimeout<T>(
  invoke: (timeoutMs: number) => PromiseLike<{ data: T | null; error: DraftInvokeError | null }>, // fungsi pemanggil Edge Function dengan batas waktu
  timeoutMs: number = DRAFT_CLIENT_TIMEOUT_MS, // batas waktu (bawaan 40 detik)
): Promise<T | null> { // hasil: data atau null
  // Destructuring: mengambil properti `data` dan `error` dari objek hasil sekaligus ke dua variabel. `await` menunggu sampai
  // panggilan jaringan selesai atau batas waktunya habis (saat itu `error` terisi, bukan melempar).
  const { data, error } = await invoke(timeoutMs);
  // `await` juga dipakai di dalam `new Error(...)` karena draftErrorMessage async (membaca badan jawaban server).
  if (error) throw new Error(await draftErrorMessage(error));
  // Tanpa galat: kembalikan data.
  return data;
}

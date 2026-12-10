/**
 * supabase/functions/_shared/chat-chain.ts : menjalankan SATU permintaan chat melalui RANTAI model AI. Model pertama
 * dicoba dulu; bila gagal atau jawabannya ditolak, dicoba model berikutnya, sampai ada yang diterima atau rantai habis.
 *
 * PERAN FILE
 * Menyediakan fungsi generik `runChain<T>` yang tidak tahu isi prompt. Ia hanya mengurus: urutan kandidat model,
 * batas waktu per panggilan, anggaran waktu total, anggaran khusus Numes, pencatatan alasan gagal, dan
 * pembersihan "rantai pikir" (reasoning) dari jawaban. Menilai apakah jawaban layak dipakai diserahkan ke
 * pemanggil lewat fungsi `accept`. Jawaban dianggap berhasil hanya bila `accept` mengembalikan nilai bukan null.
 *
 * KONTEKS: EDGE FUNCTION DAN DENO
 * Edge Function = fungsi server kecil milik Supabase yang berjalan di runtime Deno. Folder `_shared` berisi kode
 * bersama antar fungsi. File ini TypeScript murni (tanpa API Deno), dan `fetch` serta logger bisa diganti saat
 * tes (`fetchFn`, `logger`), sehingga bisa dites dengan `node --test`.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh: supabase/functions/green-career-assessment/index.ts (dua pemanggilan `runChain` di file
 * itu). Memanggil: providers.ts (`postChat`, `chatBody`), output-guard.ts (`stripReasoning`),
 * numes-keys.ts (`NumesBudget`). Fungsi generate-application/index.ts memakai pola loop yang sama tetapi punya
 * loop sendiri di dalam file itu.
 * Analogi Laravel: seperti job dengan daftar fallback ("coba mailer A, kalau gagal mailer B") yang dibungkus
 * satu fungsi helper.
 *
 * DAFTAR ISI
 *   - ChainAttempt, ChainResult<T>, ChainLogger, ChainOptions<T> : tipe masukan dan keluaran.
 *   - consoleLogger : logger bawaan (console.error / console.log).
 *   - networkReason : kode alasan galat jaringan ("timeout" atau "network").
 *   - runChain      : fungsi utama.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa fungsinya generik (`<T>`)?
 *   J: Tiap pemanggil menginginkan bentuk hasil berbeda (objek penilaian, skor, dsb.). `accept` mengubah teks
 *      jawaban menjadi `T`, atau null bila jawabannya tidak layak, dan `runChain` mengembalikan `T` itu apa adanya.
 *   T: Apa saja yang dicatat di log?
 *   J: Hanya nama model, kode alasan (network, timeout, http_<status>, bad_json, empty, rejected), dan lama
 *      panggilan. Isi prompt, isi jawaban, badan galat penyedia, dan kunci tidak pernah dicatat.
 *   T: Kenapa kandidat pertama selalu dicoba walau anggaran waktu sudah lewat?
 *   J: Pengecekan anggaran mensyaratkan `attempts.length > 0`, jadi hanya kandidat sesudah percobaan pertama yang
 *      bisa dilewati.
 */
// Menjalankan satu permintaan chat lewat rantai model (providers.ts): coba model pertama, bila gagal atau jawabannya
// ditolak coba model berikutnya. TypeScript murni tanpa API Deno, supaya bisa dites dengan node:test (fetch dan
// logger bisa diganti).
//
// Pola yang sama dengan loop di generate-application/index.ts: satu batas waktu per panggilan, satu baris log per
// kandidat, dan jawaban hanya dianggap berhasil bila lolos fungsi `accept`. Perbedaannya, kegagalan dicatat lewat
// console.error (dengan kode alasan pendek dan nama model), sehingga muncul di log Edge Function.
//
// Yang dicatat hanya nama model, kode alasan, dan lama panggilan. Isi prompt, isi jawaban, badan galat penyedia,
// dan kunci tidak pernah dicatat.
// Fungsi-fungsi dari providers.ts: `postChat` (satu panggilan HTTP ke penyedia, termasuk kolam kunci Numes),
// `chatBody` (menyusun JSON permintaan per penyedia), tipe `ResolvedModel` (satu kandidat: penyedia, model, URL, header).
// Awalan `type` berarti hanya tipe TypeScript yang dibuang saat dikompilasi.
import { chatBody, postChat, type ResolvedModel } from "./providers.ts";
// stripReasoning : membuang bagian penalaran ("rantai pikir") yang kadang ikut dalam jawaban model, mengembalikan objek dengan `.text`.
import { stripReasoning } from "./output-guard.ts";
// NumesBudget : penghitung jatah waktu bersama untuk semua entri Numes dalam satu permintaan (numes-keys.ts).
import { NumesBudget } from "./numes-keys.ts";

// ChainAttempt : satu catatan percobaan: nama entri model, hasil ("accepted" atau kode alasan gagal), dan lama (ms).
export interface ChainAttempt {
  model: string;
  /** "accepted" atau kode alasan: network, timeout, http_<status>, bad_json, empty, rejected. */
  outcome: string;
  ms: number;
}

// ChainResult<T> : hasil akhir berupa "discriminated union". Cek `ok` dulu: bila true ada `value`, `model`
// pemenang, dan semua `attempts`; bila false hanya ada `attempts`. Kompiler TypeScript memaksa pemanggil memeriksa `ok`.
export type ChainResult<T> =
  | { ok: true; value: T; model: string; attempts: ChainAttempt[] }
  | { ok: false; attempts: ChainAttempt[] };

// ChainLogger : antarmuka logger minimal supaya tes bisa menggantinya dengan penampung.
export interface ChainLogger {
  error(line: string): void;
  log(line: string): void;
}

// ChainOptions<T> : semua pengaturan satu rantai. Field wajib: tag, messages, temperature, maxTokens, timeoutMs, accept.
// Field opsional (tanda `?`): budgetMs, numesTimeoutMs, fetchFn, logger, now (ketiganya terakhir untuk tes).
export interface ChainOptions<T> {
  /** Awalan baris log, misalnya "[green-career-assessment]". */
  tag: string;
  messages: { role: string; content: string }[];
  temperature: number;
  maxTokens: number;
  /** Batas waktu satu panggilan. */
  timeoutMs: number;
  /** Total waktu rantai; kandidat berikutnya tidak dicoba bila sudah lewat. Tanpa batas bila kosong. */
  budgetMs?: number;
  /** Batas waktu satu percobaan Numes (ms), terpisah dari `timeoutMs`. Bawaan 12 detik (secret NUMES_TIMEOUT_MS). */
  numesTimeoutMs?: number;
  /** Ubah teks jawaban (tanpa rantai pikir) menjadi nilai, atau null bila tidak layak dipakai. */
  accept: (text: string) => T | null;
  fetchFn?: typeof fetch;
  logger?: ChainLogger;
  now?: () => number;
}

// consoleLogger : logger bawaan; `console.error` tampil di log Edge Function (dashboard Supabase).
const consoleLogger: ChainLogger = {
  error: (line) => console.error(line),
  log: (line) => console.log(line),
};

/**
 * networkReason : memberi kode alasan pendek untuk galat jaringan. `(e as {...} | null)?.name ?? ""` membaca
 * properti `name` dengan aman dari nilai bertipe unknown. "TimeoutError" atau "AbortError" (dibatalkan oleh
 * batas waktu) menjadi "timeout", selain itu "network".
 */
/** Kode alasan pendek untuk galat jaringan: timeout bila dibatalkan oleh batas waktu, selain itu network. */
function networkReason(e: unknown): string {
  const name = String((e as { name?: unknown } | null)?.name ?? "");
  return name === "TimeoutError" || name === "AbortError" ? "timeout" : "network";
}

/**
 * runChain : menjalankan rantai model sampai ada jawaban yang diterima.
 *
 * Parameter : `models` (kandidat berurutan, hasil resolveChain di providers.ts) dan `opts` (lihat ChainOptions).
 * Nilai kembali : `{ ok: true, value, model, attempts }` bila ada yang diterima, atau `{ ok: false, attempts }`.
 *
 * Langkah kerja per kandidat:
 *   1. Bila anggaran total (`budgetMs`) sudah terlewati dan sudah ada percobaan sebelumnya, berhenti dan catat
 *      `chain_budget_exhausted`.
 *   2. Panggil `postChat` dengan batas waktu `timeoutMs`; kandidat Numes memakai kolam kunci dan `numesBudget`.
 *   3. Galat jaringan atau timeout -> catat alasan, lanjut ke kandidat berikutnya.
 *   4. Status HTTP bukan 2xx -> alasan `http_<status>`, lanjut.
 *   5. Badan bukan JSON -> `bad_json`, lanjut.
 *   6. Ambil `choices[0].message.content`, buang rantai pikir; kosong -> `empty`, lanjut.
 *   7. Serahkan ke `accept`; hasil null -> `rejected`, lanjut.
 *   8. Bila diterima, catat "accepted", kembalikan hasil.
 *
 * Efek samping : panggilan HTTP keluar ke penyedia AI dan baris log. Tidak menulis ke database.
 * Kalau diubah: menghapus `continue` setelah `fail(...)` membuat kode lanjut memproses respons yang gagal.
 * Mengubah syarat `attempts.length > 0` memungkinkan rantai berhenti tanpa mencoba satu model pun.
 */
export async function runChain<T>(models: ResolvedModel[], opts: ChainOptions<T>): Promise<ChainResult<T>> {
    // `??` : pakai fungsi pengganti dari tes bila ada, kalau tidak `fetch` bawaan. `Date.now` jadi jam bawaan.
  const doFetch = opts.fetchFn ?? fetch;
  const logger = opts.logger ?? consoleLogger;
  const now = opts.now ?? Date.now;
  const attempts: ChainAttempt[] = [];
  const chainStart = now();
  // Semua entri Numes berbagi satu jatah waktu (paling banyak 40% budgetMs dan 15 detik), supaya Numes yang lambat
  // tidak menghabiskan waktu yang dicadangkan untuk Gemini dan penyedia lain.
  const numesBudget = new NumesBudget({ totalBudgetMs: opts.budgetMs });

    // Loop atas semua kandidat model, berurutan. Setiap `continue` di bawah berarti "kandidat ini gagal, coba berikutnya".
  for (const candidate of models) {
        // Berhenti bila anggaran waktu total terlampaui. Kandidat pertama (attempts.length === 0) tetap dicoba.
    if (opts.budgetMs !== undefined && attempts.length > 0 && now() - chainStart >= opts.budgetMs) {
      logger.error(`${opts.tag} chain_budget_exhausted after=${attempts.length} models`);
      break;
    }
    const started = now();
        // Closure `fail`: mencatat percobaan gagal ke `attempts` dan ke log, lengkap dengan kode alasan dan lama panggilan.
    const fail = (reason: string) => {
      const ms = now() - started;
      attempts.push({ model: candidate.entry, outcome: reason, ms });
      logger.error(`${opts.tag} provider_failed reason=${reason} model=${candidate.entry} ${ms}ms`);
    };

        // Dideklarasikan di luar `try` agar bisa dipakai sesudah blok try/catch.
    let resp: Response;
    try {
      // Numes memakai kolam kunci: kunci berikutnya hanya dicoba untuk 401/402/403/429 selama anggaran rantai belum habis.
      // Batas waktu Numes melepas modelnya dan mendinginkannya (numes-keys.ts), lalu rantai lanjut ke kandidat berikutnya.
      resp = await postChat(candidate, {
        fetchFn: doFetch,
        timeoutMs: () => opts.timeoutMs,
        numesTimeoutMs: opts.numesTimeoutMs,
        numesBudget,
                // canRetry : jawaban atas "boleh mencoba kunci Numes berikutnya?". Ya bila tidak ada batas anggaran, atau anggaran total
                // belum terlampaui sejak rantai mulai.
        canRetry: () => opts.budgetMs === undefined || now() - chainStart < opts.budgetMs,
        body: JSON.stringify(
          chatBody(candidate, opts.messages, { temperature: opts.temperature, maxTokens: opts.maxTokens }),
        ),
                // Log dari providers.ts diberi awalan `tag`; `.replace(/^\[AI\] /, "")` membuang awalan "[AI] " di awal baris.
        log: (line) => logger.error(`${opts.tag} ${line.replace(/^\[AI\] /, "")}`),
      });
    } catch (e) {
      fail(networkReason(e));
      continue;
    }
    if (!resp.ok) {
      fail(`http_${resp.status}`);
      continue;
    }
    let payload: any;
    try {
      payload = await resp.json();
    } catch {
      fail("bad_json");
      continue;
    }
        // OpenAI-compatible: teks jawaban ada di choices[0].message.content. `?.` menghindari galat bila ada bagian yang kosong.
    const raw: unknown = payload?.choices?.[0]?.message?.content;
        // `typeof raw === "string" ? raw : ""` memastikan masukan stripReasoning selalu string; `.text` hasil bersih.
    const text = stripReasoning(typeof raw === "string" ? raw : "").text;
    if (!text) {
      fail("empty");
      continue;
    }
    const value = opts.accept(text);
    if (value === null) {
      fail("rejected");
      continue;
    }
    const ms = now() - started;
    attempts.push({ model: candidate.entry, outcome: "accepted", ms });
    logger.log(`${opts.tag} model accepted ${candidate.entry} ${ms}ms`);
    return { ok: true, value, model: candidate.entry, attempts };
  }
  return { ok: false, attempts };
}

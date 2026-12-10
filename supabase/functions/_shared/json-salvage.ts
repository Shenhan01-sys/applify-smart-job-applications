/**
 * supabase/functions/_shared/json-salvage.ts : membaca objek JSON dari jawaban model AI, dan menyelamatkan isi
 * surat lamaran bila JSON-nya rusak atau terpotong.
 *
 * PERAN FILE
 * Model diminta menjawab dalam format JSON (berisi `coverLetter`, `matchScore`, dst.), tetapi jawabannya sering
 * tidak sempurna: dibungkus pagar kode ```json, ada baris baru mentah di dalam string, atau terpotong di tengah
 * karena batas token. Bila JSON gagal diurai, dulu seluruh teks mentah dipakai sebagai surat. Teks itu diawali
 * "{" sehingga validator menolaknya (`not_a_letter`), padahal suratnya ada di dalamnya. File ini mencoba beberapa
 * cara baca, dan terakhir mengambil nilai `coverLetter` saja.
 *
 * KONTEKS: EDGE FUNCTION DAN DENO
 * Edge Function = fungsi server kecil milik Supabase yang berjalan di runtime Deno. Folder `_shared` berisi kode
 * bersama antar fungsi. File ini TypeScript murni tanpa impor, jadi bisa dites dengan `node --test`.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh: supabase/functions/generate-application/index.ts (alias lokal `extractJson` yang memanggil
 * `extractDraftJson` pada teks jawaban model). Dites oleh tests/jsonSalvage.test.ts.
 * Analogi Laravel: seperti `json_decode` yang dibungkus helper tahan banting, mirip `try { } catch { }` berlapis
 * dengan beberapa upaya perbaikan sebelum menyerah.
 *
 * DAFTAR ISI
 *   - escapeControlCharsInStrings : mengganti baris baru/tab mentah di dalam string JSON dengan bentuk escape.
 *   - tryParse (privat)           : JSON.parse yang hanya menerima objek, tidak melempar galat.
 *   - salvageCoverLetter          : mengambil nilai `coverLetter` dari JSON rusak atau terpotong.
 *   - extractDraftJson            : fungsi utama (diekspor), memanggil ketiganya secara berurutan.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa tidak cukup `JSON.parse(teks)`?
 *   J: JSON.parse menolak baris baru mentah di dalam string dan menolak teks terpotong. Model sering
 *      menghasilkan keduanya, sehingga pengguna mendapat galat padahal suratnya sudah ada.
 *   T: Apa yang terjadi bila jawaban terpotong tepat di tengah sebuah escape, misalnya `\u00`?
 *   J: `salvageCoverLetter` membuang sisa escape yang patah di akhir (regex `\\u[0-9a-fA-F]{0,3}$|\\$`) sebelum diurai.
 *   T: Bagaimana kita tahu hasil diselamatkan, bukan JSON utuh?
 *   J: Objek hasil diberi penanda `salvaged: true`.
 */
// Membaca objek JSON dari jawaban model untuk draf lamaran. TypeScript murni tanpa import, supaya dites dengan node:test.
//
// Latar belakang (23 November 2026, draf GoTo Data Scientist Intern): dua jawaban Claude ditolak not_a_letter.
// Bila JSON tidak bisa diurai (terpotong di tengah, atau ada baris baru mentah di dalam string), seluruh teks mentah
// dipakai sebagai surat. Teks itu diawali "{" sehingga validator menolaknya, padahal suratnya ada di dalamnya.

/**
 * escapeControlCharsInStrings : mengganti karakter kontrol mentah (baris baru, tab, dst.) yang berada DI DALAM
 * literal string JSON dengan bentuk escape-nya (`\n`, `\r`, `\t`, `\u00XX`). JSON.parse menolak karakter kontrol
 * mentah di dalam string, padahal model sering menaruh enter asli di tengah surat.
 *
 * Parameter : `s` teks JSON (mungkin rusak). Nilai kembali : teks yang sama, dengan string-nya sudah aman.
 * Cara kerja: mesin keadaan (state machine) satu karakter demi satu karakter dengan dua penanda:
 *   - `inString` : sedang berada di dalam tanda kutip atau tidak;
 *   - `escaped`  : karakter sebelumnya adalah backslash, jadi karakter ini milik escape (mis. \" ) dan disalin apa adanya.
 * Di luar string semua karakter disalin tanpa diubah.
 * Efek samping : tidak ada. Kalau diubah: menghapus pengecekan `escaped` membuat `\"` dianggap penutup string.
 */
/** Ganti baris baru, tab, dan karakter kontrol mentah di dalam literal string JSON dengan bentuk escape-nya. */
export function escapeControlCharsInStrings(s: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
    // `for (const ch of s)` melangkah per karakter (per code point, aman untuk emoji).
  for (const ch of s) {
    if (inString) {
      if (escaped) {
        escaped = false;
        out += ch;
        continue;
      }
      if (ch === "\\") {
        escaped = true;
        out += ch;
        continue;
      }
      if (ch === '"') {
        inString = false;
        out += ch;
        continue;
      }
            // Karakter kontrol = kode di bawah 0x20 (spasi). Baris baru dan tab punya bentuk escape pendek; yang lain pakai \u00XX
            // (`toString(16)` = heksadesimal, `padStart(4, "0")` = lengkapi jadi 4 digit).
      const code = ch.charCodeAt(0);
      if (ch === "\n") out += "\\n";
      else if (ch === "\r") out += "\\r";
      else if (ch === "\t") out += "\\t";
      else if (code < 0x20) out += `\\u${code.toString(16).padStart(4, "0")}`;
      else out += ch;
      continue;
    }
    if (ch === '"') inString = true;
    out += ch;
  }
  return out;
}

/**
 * tryParse : JSON.parse yang tidak pernah melempar galat. Mengembalikan objek biasa, atau null bila teks tidak
 * valid, atau hasilnya bukan objek (angka, string, array, null ditolak lewat `!Array.isArray(v)` dan `typeof v === "object"`).
 */
function tryParse(s: string): any {
  try {
    const v = JSON.parse(s);
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

/**
 * salvageCoverLetter : menyelamatkan nilai kunci `coverLetter` dari JSON yang rusak atau terpotong.
 *
 * Parameter : `s` teks jawaban model. Nilai kembali : isi surat (string tidak kosong), atau null.
 * Langkah kerja:
 *   1. Cari awal nilai dengan regex `/"coverLetter"\s*:\s*"/` : teks `"coverLetter"`, spasi opsional, titik dua,
 *      spasi opsional, lalu tanda kutip pembuka nilai. Tidak ketemu -> null.
 *   2. Salin karakter satu per satu sampai tanda kutip penutup yang tidak di-escape. Backslash menyalin dua
 *      karakter sekaligus (backslash + karakter berikutnya), jadi `\"` tidak dianggap penutup.
 *   3. Bila string tidak pernah ditutup (jawaban terpotong), buang sisa escape yang patah di ujung.
 *   4. Escape karakter kontrol mentah, lalu urai lewat JSON.parse supaya `\n`, `é`, dst. menjadi karakter asli.
 *   5. Hasil kosong atau galat parse -> null.
 * Efek samping : tidak ada. Kalau diubah: mengganti loop manual dengan regex sederhana akan gagal pada kutip ber-escape.
 */
/**
 * Nilai string kunci `coverLetter` dari JSON yang rusak atau terpotong. Bila string-nya tidak pernah ditutup
 * (jawaban terpotong), isinya diambil sampai akhir teks lalu sisa escape yang patah dibuang. Null bila kunci tidak ada.
 */
export function salvageCoverLetter(s: string): string | null {
    // `m.index + m[0].length` = posisi tepat sesudah tanda kutip pembuka (awal isi surat).
  const m = /"coverLetter"\s*:\s*"/.exec(s);
  if (!m) return null;
  let i = m.index + m[0].length;
  let raw = "";
  let closed = false;
  while (i < s.length) {
    const ch = s[i];
        // Backslash: salin dua karakter (backslash + penerusnya) lalu lompat dua posisi, agar `\"` tidak menutup string.
    if (ch === "\\") {
      raw += s.slice(i, i + 2);
      i += 2;
      continue;
    }
        // Kutip tanpa backslash di depannya = akhir string: berarti jawaban TIDAK terpotong.
    if (ch === '"') {
      closed = true;
      break;
    }
    raw += ch;
    i++;
  }
    // Jawaban terpotong: buang `\uXX` yang belum lengkap (0 sampai 3 digit heksa di ujung) atau backslash tunggal di ujung.
  if (!closed) raw = raw.replace(/\\u[0-9a-fA-F]{0,3}$|\\$/, "");
  try {
        // Bungkus `raw` dengan kutip, escape karakter kontrolnya, buang kutip pembungkus (`slice(1, -1)`), bungkus lagi, lalu
        // JSON.parse membaca escape (`\n`, `\u...`) menjadi teks asli. Template literal di sini hanya menyusun string kutip.
    const text = JSON.parse(`"${escapeControlCharsInStrings(`"${raw}"`).slice(1, -1)}"`);
    return typeof text === "string" && text.trim() ? text : null;
  } catch {
    return null;
  }
}

/**
 * extractDraftJson : mengambil objek JSON dari jawaban model dengan beberapa upaya berurutan.
 *
 * Parameter : `s` teks mentah jawaban model. Nilai kembali : objek, atau null bila tak ada yang terbaca.
 * Langkah kerja:
 *   1. Buang pagar kode markdown (``` atau ```json, tanpa peduli huruf besar/kecil) lalu `trim()`.
 *   2. Siapkan kandidat: seluruh teks, dan potongan dari "{" pertama sampai "}" terakhir (membuang kata pengantar
 *      model di depan/belakang).
 *   3. Untuk tiap kandidat coba urai apa adanya; bila gagal, urai lagi sesudah escape karakter kontrol.
 *   4. Bila semua gagal, coba `salvageCoverLetter`; sukses -> `{ coverLetter, salvaged: true }`.
 *   5. Tetap gagal -> null.
 * Efek samping : tidak ada. Kalau diubah: menghapus langkah 4 mengembalikan bug lama (surat hilang bila JSON rusak).
 */
/**
 * Objek JSON dari jawaban model: pagar kode dibuang, lalu diurai apa adanya, dari "{" pertama sampai "}" terakhir,
 * dan sekali lagi sesudah karakter kontrol mentah di dalam string di-escape. Bila semua gagal tetapi kunci
 * coverLetter masih terbaca, dikembalikan `{ coverLetter, salvaged: true }` supaya suratnya tidak hilang.
 */
export function extractDraftJson(s: string): Record<string, any> | null {
    // Regex /```(?:json)?/gi : tiga backtick diikuti kata "json" opsional (`(?:...)?` = grup tanpa penangkapan, boleh tidak ada);
    // `g` = semua kemunculan, `i` = abaikan huruf besar/kecil.
  const cleaned = s.replace(/```(?:json)?/gi, "").trim();
  const a = cleaned.indexOf("{");
  const b = cleaned.lastIndexOf("}");
    // Kandidat pertama = seluruh teks. Kandidat kedua (bila ada "{" lalu "}" sesudahnya) = potongan antara keduanya.
  const candidates = [cleaned];
  if (a >= 0 && b > a) candidates.push(cleaned.slice(a, b + 1));
  for (const c of candidates) {
        // `??` = bila upaya pertama menghasilkan null, coba upaya kedua (dengan karakter kontrol di-escape).
    const v = tryParse(c) ?? tryParse(escapeControlCharsInStrings(c));
    if (v) return v;
  }
  const letter = salvageCoverLetter(cleaned);
  return letter ? { coverLetter: letter, salvaged: true } : null;
}

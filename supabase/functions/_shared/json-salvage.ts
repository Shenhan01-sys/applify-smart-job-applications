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
  /**
   * Hasil yang dibangun karakter demi karakter; akhirnya dikembalikan sebagai teks JSON yang sudah aman.
   * Konsep: standar JSON melarang karakter kontrol mentah (baris baru, tab) di dalam string, tetapi model sering menulis surat dengan baris baru asli. `JSON.parse` lalu melempar galat.
   * Contoh masukan: `{"coverLetter": "Halo,<baris baru asli>Saya ..."}`; keluaran: `{"coverLetter": "Halo,\nSaya ..."}` (dua karakter `\` dan `n`), yang bisa diurai.
   * Kalau diubah: bila fungsi ini dihapus atau tidak dipanggil, jawaban model yang sebenarnya utuh ditolak sebagai JSON rusak dan pengguna melihat galat padahal suratnya ada.
   */
  let out = "";
  // Penanda: pembaca sedang berada di dalam literal string (di antara sepasang kutip).
  let inString = false;
  // Penanda: karakter sebelumnya adalah backslash, jadi karakter ini bagian dari urutan escape.
  let escaped = false;
    // `for (const ch of s)` melangkah per karakter (per code point, aman untuk emoji).
  for (const ch of s) {
    // Cabang di dalam string: di sinilah karakter kontrol diperbaiki.
    if (inString) {
      // Karakter sebelumnya backslash: karakter ini milik escape (misalnya `n` pada `\n` atau `"` pada `\"`), salin apa adanya.
      if (escaped) {
        // Escape selesai: kembali ke keadaan normal.
        escaped = false;
        // Salin karakter ke hasil.
        out += ch;
        // Lanjut ke karakter berikutnya.
        continue;
      }
      // Backslash membuka urutan escape: karakter berikutnya tidak boleh ditafsirkan (supaya `\"` tidak dikira penutup string).
      if (ch === "\\") {
        // Naikkan penanda escape.
        escaped = true;
        // Salin backslash ke hasil.
        out += ch;
        // Lanjut ke karakter berikutnya.
        continue;
      }
      // Kutip tanpa backslash di depannya = penutup string.
      if (ch === '"') {
        // Keluar dari keadaan di dalam string.
        inString = false;
        // Salin kutip ke hasil.
        out += ch;
        // Lanjut ke karakter berikutnya.
        continue;
      }
            // Karakter kontrol = kode di bawah 0x20 (spasi). Baris baru dan tab punya bentuk escape pendek; yang lain pakai \u00XX
            // (`toString(16)` = heksadesimal, `padStart(4, "0")` = lengkapi jadi 4 digit).
      const code = ch.charCodeAt(0);
      // Baris baru mentah diganti dua karakter `\n` (escape JSON yang sah).
      if (ch === "\n") out += "\\n";
      // Carriage return mentah (`\r`, sisa baris baru gaya Windows) diganti `\r`.
      else if (ch === "\r") out += "\\r";
      // Tab mentah diganti `\t`.
      else if (ch === "\t") out += "\\t";
      // Karakter kontrol lain (kode di bawah spasi) diganti `\uXXXX` empat digit heksa.
      else if (code < 0x20) out += `\\u${code.toString(16).padStart(4, "0")}`;
      // Karakter biasa disalin tanpa perubahan.
      else out += ch;
      // Lanjut ke karakter berikutnya.
      continue;
    }
    // Di luar string: kutip membuka string baru.
    if (ch === '"') inString = true;
    // Salin karakter ke hasil (di luar string tidak ada yang diubah).
    out += ch;
  }
  // Kembalikan teks JSON yang sudah aman.
  return out;
}

/**
 * tryParse : JSON.parse yang tidak pernah melempar galat. Mengembalikan objek biasa, atau null bila teks tidak
 * valid, atau hasilnya bukan objek (angka, string, array, null ditolak lewat `!Array.isArray(v)` dan `typeof v === "object"`).
 */
function tryParse(s: string): any {
  // Blok `try`: `JSON.parse` melempar galat bila teks bukan JSON valid.
  try {
    // Urai teks menjadi nilai JavaScript.
    const v = JSON.parse(s);
    // Terima hanya objek biasa; angka, string, array, dan null ditolak karena draf lamaran harus berupa objek.
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch { // Parse gagal (JSON rusak/terpotong): jatuh ke blok catch, hasilnya null, tidak melempar galat.
    // Gagal urai: kembalikan null (penelepon akan mencoba cara lain).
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
  // Tidak ada bagian `"coverLetter": "` dalam teks: tidak ada yang bisa diselamatkan.
  if (!m) return null;
  // Penunjuk `i` dimulai tepat sesudah kutip pembuka isi surat.
  let i = m.index + m[0].length;
  // Penampung isi surat mentah (masih dengan escape-nya).
  let raw = "";
  // Penanda: sudah bertemu kutip penutup (jawaban tidak terpotong).
  let closed = false;
  // Baca teks sampai habis atau sampai kutip penutup.
  while (i < s.length) {
    // Karakter pada posisi `i`.
    const ch = s[i];
        // Backslash: salin dua karakter (backslash + penerusnya) lalu lompat dua posisi, agar `\"` tidak menutup string.
    if (ch === "\\") {
      // Salin backslash dan karakter sesudahnya sebagai satu pasangan.
      raw += s.slice(i, i + 2);
      // Lompat dua posisi.
      i += 2;
      // Lanjut ke putaran berikutnya.
      continue;
    }
        // Kutip tanpa backslash di depannya = akhir string: berarti jawaban TIDAK terpotong.
    if (ch === '"') {
      // Tandai: string tertutup normal.
      closed = true;
      // Berhenti membaca.
      break;
    }
    // Karakter biasa: tambahkan ke isi surat.
    raw += ch;
    // Geser ke karakter berikutnya.
    i++;
  }
    // Jawaban terpotong: buang `\uXX` yang belum lengkap (0 sampai 3 digit heksa di ujung) atau backslash tunggal di ujung.
  if (!closed) raw = raw.replace(/\\u[0-9a-fA-F]{0,3}$|\\$/, "");
  /**
   * Blok `try`: `JSON.parse` di bawah bisa gagal bila sisa teks tidak valid.
   * Konsep: surat dibungkus kutip lalu diurai oleh `JSON.parse` agar urutan escape (`\n`, `é`) berubah menjadi karakter aslinya.
   */
  try {
        // Bungkus `raw` dengan kutip, escape karakter kontrolnya, buang kutip pembungkus (`slice(1, -1)`), bungkus lagi, lalu
        // JSON.parse membaca escape (`\n`, `\u...`) menjadi teks asli. Template literal di sini hanya menyusun string kutip.
    const text = JSON.parse(`"${escapeControlCharsInStrings(`"${raw}"`).slice(1, -1)}"`);
    // Terima hanya string yang tidak kosong setelah spasi dibuang.
    return typeof text === "string" && text.trim() ? text : null;
  } catch { // Parse gagal: null (penelepon memakai nilai cadangan).
    // Gagal: kembalikan null.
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
/**
 * Pintu masuk parsing jawaban model: mencoba tiga strategi berurutan, dari yang paling ketat sampai yang paling longgar.
 * Contoh masukan 1 (rapi): `{"coverLetter": "..."}` diurai langsung. Contoh 2 (berpagar): "```json {...} ```" setelah pagar dibuang. Contoh 3 (terpotong): `{"coverLetter": "Halo, saya ...` diselamatkan oleh `salvageCoverLetter` dan hasilnya diberi `salvaged: true`.
 * Bila semua gagal: mengembalikan null; penelepon menganggap jawaban model gagal dan memakai jalur cadangan (coba model lain atau menolak).
 * Kalau diubah: tanpa strategi 3, jawaban yang terpotong karena batas token dibuang seluruhnya; tanpa strategi 2, jawaban yang diawali kalimat pembuka dari model ("Berikut JSON-nya: {...}") gagal diurai.
 */
export function extractDraftJson(s: string): Record<string, any> | null {
    // Regex /```(?:json)?/gi : tiga backtick diikuti kata "json" opsional (`(?:...)?` = grup tanpa penangkapan, boleh tidak ada);
    // `g` = semua kemunculan, `i` = abaikan huruf besar/kecil.
  const cleaned = s.replace(/```(?:json)?/gi, "").trim();
  // Posisi kurung kurawal buka pertama (-1 bila tidak ada).
  const a = cleaned.indexOf("{");
  // Posisi kurung kurawal tutup terakhir.
  const b = cleaned.lastIndexOf("}");
    // Kandidat pertama = seluruh teks. Kandidat kedua (bila ada "{" lalu "}" sesudahnya) = potongan antara keduanya.
  const candidates = [cleaned];
  // Kandidat kedua: potongan dari `{` pertama sampai `}` terakhir, membuang kalimat pembuka atau penutup di luar JSON.
  if (a >= 0 && b > a) candidates.push(cleaned.slice(a, b + 1));
  // Coba tiap kandidat berurutan.
  for (const c of candidates) {
        // `??` = bila upaya pertama menghasilkan null, coba upaya kedua (dengan karakter kontrol di-escape).
    const v = tryParse(c) ?? tryParse(escapeControlCharsInStrings(c));
    // Berhasil: kembalikan objek hasil urai.
    if (v) return v;
  }
  // Strategi terakhir: selamatkan hanya isi `coverLetter` dari teks yang mungkin terpotong.
  const letter = salvageCoverLetter(cleaned);
  // Bila ada, bungkus kembali jadi objek dengan penanda `salvaged: true` (jejak bahwa jawaban tidak utuh); bila tidak, null.
  return letter ? { coverLetter: letter, salvaged: true } : null;
}

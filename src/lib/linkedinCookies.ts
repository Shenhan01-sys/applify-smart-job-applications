/**
 * linkedinCookies.ts: pengurai (parser) isian cookie LinkedIn yang ditempel pengguna.
 *
 * PERAN
 * Untuk jalur lamaran LinkedIn, worker perlu "sesi login" LinkedIn milik pengguna. Pengguna menempelkan cookie
 * browser-nya di halaman Sesi LinkedIn. Isian itu bisa berbentuk macam-macam (hasil ekstensi cookie berformat
 * JSON, peta JSON, atau teks header `Cookie:`). `parseCookieInput` menyeragamkan semuanya menjadi satu peta
 * `{ nama: nilai }` dan memastikan cookie wajib `li_at` ada. Fungsinya murni dan tanpa impor, sehingga mudah dites.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipanggil `src/routes/linkedin-session.tsx` (`handleImport`) saat tombol impor ditekan. Bila hasilnya
 *   `ok: false`, pesan galat ditampilkan di formulir; bila `ok: true`, `parsed.cookies` dikirim lewat
 *   `importSession` (hook `useLinkedInSession` di `src/hooks/useAutomation.ts`) ke
 *   `automationApi` (`src/services/automationApi.ts`) lalu `POST /api/linkedin/import` di backend Fastify.
 * - Tes: `tests/linkedinSession.test.ts`.
 *
 * ANALOGI LARAVEL
 * Mirip method kecil di FormRequest yang menormalkan input (`prepareForValidation`) sekaligus memvalidasinya.
 * Tipe kembalian berbentuk "berhasil atau gagal dengan pesan" menggantikan pola melempar ValidationException.
 *
 * DAFTAR ISI
 * - `CookieParse`    : tipe hasil (`ok: true` + cookies, atau `ok: false` + message).
 * - `NEED_LI_AT`     : pesan galat bila cookie `li_at` tidak ada.
 * - `parseCookieInput`: fungsi pengurai utama.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa cookie, bukan login dengan username dan password LinkedIn?"
 *    Alasan pastinya tidak tercatat di file ini; kemungkinan supaya Applify tidak perlu memegang kata sandi
 *    LinkedIn pengguna (cookie sesi `li_at` bisa dicabut pengguna dengan keluar dari LinkedIn).
 * 2. "Apakah nilai cookie bisa bocor lewat pesan galat?"
 *    Tidak. Semua pesan galat di file ini teks tetap dan tidak memuat isi cookie (lihat komentar lama di bawah).
 * 3. "Apa yang terjadi bila yang ditempel bukan JSON dan tidak mengandung tanda `=`?"
 *    Cabang terakhir mengembalikan pesan "Format tidak dikenali" tanpa memproses apa pun.
 */

/**
 * Mengubah isian cookie LinkedIn yang ditempel pengguna menjadi peta { nama: nilai } yang diminta backend
 * (POST /api/linkedin/import wajib punya `cookies.li_at`). Murni dan tanpa impor, supaya bisa dites.
 *
 * Format yang diterima:
 *  1. JSON dari ekstensi cookie: [{"name":"li_at","value":"..."}, ...]
 *  2. JSON peta: {"li_at":"...","JSESSIONID":"..."}
 *  3. Teks header Cookie: li_at=...; JSESSIONID=...
 *
 * Nilai cookie tidak pernah dimasukkan ke pesan galat.
 */
/*
 * Rincian CookieParse: union (gabungan) dengan penanda `ok`. Ini pola "discriminated union": dengan memeriksa
 * `result.ok`, TypeScript tahu sisa field yang tersedia (`cookies` bila true, `message` bila false).
 * `Record<string, string>` = objek dengan kunci string dan nilai string, seperti array asosiatif PHP.
 */
export type CookieParse = { ok: true; cookies: Record<string, string> } | { ok: false; message: string };

// Pesan standar bila `li_at` tidak ditemukan. Dipakai di akhir fungsi `parseCookieInput`. Dijadikan konstanta
// supaya teksnya mudah ditemukan dan diubah.
const NEED_LI_AT = "Cookie li_at tidak ditemukan. Cookie ini wajib ada. Lihat tab Panduan untuk cara mengambilnya.";

/**
 * Mengurai teks cookie LinkedIn dari pengguna menjadi peta `{ nama: nilai }`.
 *
 * Parameter: `raw` = teks mentah dari kolom tempel (boleh kosong atau null saat runtime).
 * Nilai kembali: `{ ok: true, cookies }` bila `li_at` ada, atau `{ ok: false, message }` berisi pesan siap tampil.
 *
 * Langkah kerja:
 * 1. Rapikan teks (`trim`). Kosong -> galat "Tempel cookie LinkedIn dulu".
 * 2. Coba `JSON.parse`. Bila berhasil, anggap format JSON:
 *    a. Array -> ambil tiap elemen yang punya `name` dan `value` bertipe string (format ekstensi cookie).
 *    b. Objek -> ambil setiap pasangan kunci/nilai yang nilainya string (format peta).
 *    c. Lainnya (angka, string JSON, null) -> galat "Isian bukan daftar cookie".
 * 3. Bila bukan JSON tetapi memuat `=`, anggap teks header Cookie: pecah per `;`, lalu per tanda `=` pertama.
 * 4. Bila bukan JSON dan tanpa `=` -> galat "Format tidak dikenali".
 * 5. Terakhir pastikan `li_at` ada dan tidak kosong; bila tidak -> `NEED_LI_AT`.
 *
 * Kasus tepi: bagian tanpa `=` atau dengan `=` di posisi pertama dilewati (`i <= 0`); nilai cookie yang
 * mengandung `=` tetap utuh karena hanya `=` PERTAMA yang dipakai memisahkan nama dan nilai (cukup umum pada
 * nilai berformat base64); entri dengan nilai kosong dibuang.
 * Efek samping: tidak ada (fungsi murni). Nilai cookie tidak dimasukkan ke pesan galat mana pun.
 *
 * Kalau diubah: menghapus pengecekan `li_at` membuat impor lolos tanpa cookie wajib, lalu backend menolaknya
 * (`cookies.li_at` wajib). Mengganti `text.split(";")` menjadi pemisah lain merusak format teks header Cookie.
 */
export function parseCookieInput(raw: string): CookieParse {
  // `raw ?? ""` melindungi dari null/undefined saat runtime walau tipenya string (data berasal dari kolom UI).
  const text = (raw ?? "").trim();
  if (!text) return { ok: false, message: "Tempel cookie LinkedIn dulu di kolom yang tersedia." }; // kosong: pesan agar menempel cookie

  // Wadah hasil: `Record<string, string>` = objek nama->nilai, mirip array asosiatif PHP.
  const cookies: Record<string, string> = {};
  // `unknown` = tipe "belum tahu isinya"; TypeScript memaksa kita memeriksa dulu sebelum memakainya.
  let parsed: unknown;
  let isJson = true; // anggap JSON dulu
  // try/catch: `JSON.parse` melempar galat bila teks bukan JSON valid. Galat itu tidak dipakai (cukup tahu
  // bahwa gagal), jadi `catch` tanpa variabel; jalur teks `name=value` dicoba sesudahnya.
  try {
    parsed = JSON.parse(text); // coba baca sebagai JSON
  } catch { // bukan JSON
    isJson = false; // berarti teks name=value
  }

  if (isJson) { // kasus JSON:
    if (Array.isArray(parsed)) { // array objek cookie
      // Format ekstensi cookie: [{"name":"li_at","value":"..."}, ...]. Elemen yang bukan objek dilewati.
      for (const item of parsed) {
        // Type assertion: kita beri tahu TypeScript bentuk yang kita harapkan; pengecekan `typeof` di baris
        // berikut yang benar-benar memastikannya saat runtime. `| null` karena JSON bisa memuat `null`.
        const c = item as { name?: unknown; value?: unknown } | null;
        // `c &&` mencegah galat pada null; `c.name` (tanpa isi) dibuang supaya kunci "" tidak masuk peta.
        if (c && typeof c.name === "string" && typeof c.value === "string" && c.name) cookies[c.name] = c.value;
      }
    } else if (parsed && typeof parsed === "object") { // objek peta nama ke nilai
      // Format peta: {"li_at":"...","JSESSIONID":"..."}. `Object.entries` mengubah objek menjadi daftar
      // pasangan [kunci, nilai]; destructuring `[k, v]` memecah tiap pasangan menjadi dua variabel.
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof v === "string" && k) cookies[k] = v; // ambil nilai berupa teks dengan nama tidak kosong
      }
    } else { // bentuk lain: tolak
      // JSON valid tetapi bukan daftar/peta, misalnya `123`, `"teks"`, atau `null`.
      return { ok: false, message: "Isian bukan daftar cookie. Pakai format JSON dari panduan atau teks name=value." };
    }
  } else if (text.includes("=")) { // bukan JSON tetapi memuat tanda sama dengan:
    // Format header Cookie: "li_at=AAA; JSESSIONID=BBB". Pecah per titik koma.
    for (const part of text.split(";")) {
      // Posisi tanda `=` PERTAMA. `-1` (tidak ada) atau `0` (nama kosong) berarti bagian ini tidak valid.
      const i = part.indexOf("=");
      if (i <= 0) continue; // tanpa nama: lewati
      // Nama = sebelum `=`; nilai = semua sesudah `=` pertama (sehingga `=` di dalam nilai tetap utuh).
      const name = part.slice(0, i).trim();
      const value = part.slice(i + 1).trim(); // nilai setelah tanda sama dengan
      if (name && value) cookies[name] = value; // simpan bila nama dan nilai terisi
    }
  } else { // format tidak dikenali
    // Bukan JSON dan tidak ada `=`: tidak ada yang bisa diurai.
    return { ok: false, message: "Format tidak dikenali. Tempel JSON cookie atau teks seperti li_at=...; JSESSIONID=..." };
  }

  // Cookie wajib: tanpa `li_at` sesi LinkedIn tidak berguna. `!cookies["li_at"]` juga true untuk string kosong.
  if (!cookies["li_at"]) return { ok: false, message: NEED_LI_AT };
  return { ok: true, cookies }; // sukses dengan daftar cookie
}

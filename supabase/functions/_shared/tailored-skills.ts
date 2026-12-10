/**
 * supabase/functions/_shared/tailored-skills.ts : memilih "Skill yang Disorot" untuk draf lamaran dengan aturan
 * ketat, yaitu hanya skill yang benar-benar ada di profil kandidat.
 *
 * PERAN FILE
 * Model AI kadang mengisi daftar skill dengan kalimat persyaratan lowongan (misalnya "Memiliki kemampuan analisa
 * yang baik"). Daftar itu tidak boleh dipakai apa adanya. Fungsi `selectTailoredSkills` memotong keluaran model
 * dengan irisan terhadap daftar skill profil pengguna, lalu menambahkan skill profil yang memang disebut di teks
 * lowongan. Hasil akhirnya selalu memakai ejaan dari profil, dan tidak pernah memuat kalimat dari lowongan.
 *
 * KONTEKS: EDGE FUNCTION DAN DENO
 * Edge Function = fungsi server kecil milik Supabase yang berjalan di runtime Deno. Folder `_shared` berisi kode
 * bersama antar fungsi. File ini TypeScript murni tanpa impor, jadi jalan di Deno dan di `node --test`.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh: supabase/functions/generate-application/index.ts (`selectTailoredSkills(...)` saat menyusun
 * hasil draf, sesudah model menjawab). Dites oleh tests/edgeTailoredSkills.test.ts. Aturan penyorotan yang sama
 * ditiru di sisi frontend oleh src/lib/matchScore.ts supaya draf baru dan draf lama diperlakukan sama.
 * Analogi Laravel: seperti `Collection::intersect()` antara dua daftar, ditambah normalisasi teks (huruf kecil,
 * buang tanda baca) sebelum membandingkan.
 *
 * DAFTAR ISI
 *   - norm (privat)          : menormalkan teks untuk perbandingan.
 *   - isAlnum (privat)       : apakah satu karakter huruf atau angka.
 *   - hasWord (privat)       : apakah sebuah istilah muncul sebagai KATA UTUH di dalam teks.
 *   - MIN_FREE_TEXT_LENGTH   : panjang minimum skill profil agar boleh dicocokkan ke teks bebas.
 *   - selectTailoredSkills   : fungsi utama (diekspor).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa tidak percaya saja pada daftar skill dari model?
 *   J: Dalam uji produksi 21 November 2026 model mengembalikan kalimat persyaratan sebagai "skill". Dengan
 *      irisan terhadap profil, hanya skill yang benar dimiliki kandidat yang tampil.
 *   T: Kenapa "java" tidak cocok dengan "javascript"?
 *   J: `hasWord` mewajibkan batas kata: huruf di kiri dan kanan istilah tidak boleh huruf atau angka lain.
 *   T: Kenapa skill profil pendek seperti "R" atau "Go" tidak dicocokkan ke teks lowongan?
 *   J: Dua huruf itu cocok dengan kata biasa dalam kalimat. Karena itu ada batas `MIN_FREE_TEXT_LENGTH = 3`.
 *   T: Kalau profil kosong, apa hasilnya?
 *   J: Array kosong. Tanpa irisan tidak ada skill yang bisa disorot.
 */
// "Skill yang Disorot" pada draf lamaran harus berisi skill milik kandidat, bukan kalimat persyaratan lowongan.
// Uji klik produksi 21 November 2026 (temuan 24): tiga butir berupa kalimat seperti "Memiliki kemampuan analisa
// yang baik" tampil sebagai skill yang disorot, karena keluaran model dipakai apa adanya.
//
// Aturan di sini: hasil akhir selalu irisan dengan daftar skill profil (ejaan profil dipakai), dari dua sumber:
//   1. butir keluaran model yang sama dengan, atau memuat sebagai kata utuh, sebuah skill profil;
//   2. skill profil yang disebut di teks lowongan (judul, deskripsi, requirements).
// Tanpa irisan, hasilnya kosong. Kalimat dari lowongan tidak pernah masuk.
//
// TypeScript murni tanpa impor: jalan di Deno (Edge Function) dan di `node --test`.

/**
 * norm : menormalkan teks supaya dua penulisan skill bisa dibandingkan.
 * Parameter : `text` string bebas. Nilai kembali : string huruf kecil.
 * Langkah: (1) `toLowerCase()`; (2) regex `/[^a-z0-9+#.]+/g` = satu atau lebih karakter yang BUKAN huruf a-z,
 * angka, `+`, `#`, atau `.` diganti satu spasi (tanda `^` di dalam kurung siku berarti "kecuali"; `g` = semua
 * kemunculan), sehingga "C++", "C#", "Node.js" tetap utuh; (3) `/\s+/g` meringkas spasi berderet; (4) `trim()`.
 * Kalau diubah: menghapus `+#.` dari kelas karakter membuat "c++" menjadi "c" dan "node.js" menjadi "node js".
 */
/** Huruf kecil; hanya a-z, 0-9, + # . yang dipertahankan ("c++", "c#", "node.js"); sisanya jadi spasi. */
function norm(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9+#.]+/g, " ").replace(/\s+/g, " ").trim();
}

// isAlnum : true bila `c` (satu karakter huruf kecil) adalah a-z atau 0-9. `/[a-z0-9]/.test(c)` = uji regex.
const isAlnum = (c: string): boolean => /[a-z0-9]/.test(c);

/**
 * hasWord : apakah `term` muncul di `hay` sebagai kata utuh, bukan potongan kata lain.
 * Parameter : `hay` (teks yang dicari, sudah dinormalkan), `term` (istilah, sudah dinormalkan).
 * Nilai kembali : true bila ada satu kemunculan yang lolos pengecekan batas kata.
 * Langkah kerja:
 *   1. `term` kosong -> false.
 *   2. Cari kemunculan berikutnya dengan `indexOf(term, from)`; tidak ada lagi -> false.
 *   3. Ambil karakter tepat sebelum dan sesudah kemunculan itu (spasi bila di tepi teks).
 *   4. Kemunculan dianggap kata utuh bila huruf pertama term tidak menempel pada karakter alfanumerik di kiri,
 *      DAN huruf terakhir term tidak menempel pada karakter alfanumerik di kanan. Term yang berakhir tanda
 *      (misalnya "c++") tidak wajib punya batas kanan alfanumerik.
 *   5. Bila gagal, geser `from = i + 1` dan cari kemunculan berikutnya (loop `for (;;)` tanpa kondisi = ulang
 *      terus sampai ada `return`).
 * Kalau diubah: menghapus pengecekan batas membuat "java" cocok dengan "javascript".
 */
/** `term` berdiri sendiri di `hay` (bukan potongan kata lain: "java" tidak ada di "javascript"). */
function hasWord(hay: string, term: string): boolean {
  if (!term) return false;
  let from = 0;
  for (;;) {
    const i = hay.indexOf(term, from);
    if (i < 0) return false;
    const before = i > 0 ? hay[i - 1] : " ";
    const after = i + term.length < hay.length ? hay[i + term.length] : " ";
    if (!(isAlnum(term[0]) && isAlnum(before)) && !(isAlnum(term[term.length - 1]) && isAlnum(after))) return true;
    from = i + 1;
  }
}

// MIN_FREE_TEXT_LENGTH = 3 : skill profil sependek 1 sampai 2 karakter tidak dicocokkan ke teks bebas.
/** Skill profil yang dipakai untuk mencocokkan teks bebas harus cukup panjang: "Go" atau "R" cocok dengan kata biasa. */
const MIN_FREE_TEXT_LENGTH = 3;

/**
 * selectTailoredSkills : memilih daftar skill yang disorot pada draf.
 *
 * Parameter:
 *   - modelSkills   : `unknown`, daftar skill dari keluaran model (bisa bukan array, bisa berisi non-string).
 *   - profileSkills : `readonly string[]`, skill dari profil pengguna (sumber kebenaran, ejaannya dipakai).
 *   - jobText       : teks lowongan (judul, deskripsi, requirements) yang sudah digabung pemanggil.
 *   - max           : batas jumlah hasil, bawaan 8.
 * Nilai kembali : array string berisi skill profil (ejaan profil), paling banyak `max`, urutan: yang ditunjuk
 *                 model dulu, lalu yang disebut lowongan.
 *
 * Langkah kerja:
 *   1. Bersihkan skill profil: trim, normalisasi, buang yang kurang dari 2 karakter atau kembar.
 *   2. Profil kosong -> kembalikan [].
 *   3. Sumber 1: untuk tiap butir keluaran model (hanya string, maksimal 4 kata agar kalimat persyaratan
 *      terbuang) cari skill profil yang sama persis, atau yang termuat sebagai kata utuh di butir itu, atau
 *      sebaliknya.
 *   4. Sumber 2: untuk tiap skill profil sepanjang 3+ karakter, ambil bila disebut sebagai kata utuh di teks lowongan.
 *   5. `Map` menjaga urutan masuk dan mencegah duplikat; hasil dipotong `slice(0, max)`.
 *
 * Efek samping : tidak ada (fungsi murni).
 * Kalau diubah: menaikkan batas 4 kata membuat kalimat pendek persyaratan bisa lolos; menghapus Sumber 2
 * membuat skill yang disebut lowongan tetapi tidak disebut model tidak ikut disorot.
 */
export function selectTailoredSkills(
  modelSkills: unknown,
  profileSkills: readonly string[],
  jobText: string,
  max = 8,
): string[] {
    // Bentuk `{ label, n }`: `label` = ejaan asli di profil (dipakai di hasil), `n` = bentuk normalisasi (untuk dibandingkan).
  const profile: { label: string; n: string }[] = [];
  const seen = new Set<string>();
    // Langkah 1: bersihkan skill profil. `typeof raw === "string" ? raw.trim() : ""` menolak nilai non-string.
  for (const raw of profileSkills) {
    const label = typeof raw === "string" ? raw.trim() : "";
    const n = norm(label);
    if (n.length < 2 || seen.has(n)) continue;
    seen.add(n);
    profile.push({ label, n });
  }
  if (profile.length === 0) return [];

    // `picked` : Map dari bentuk normalisasi ke label profil. Map mempertahankan urutan penambahan dan menjamin tidak ada duplikat.
  const picked = new Map<string, string>();
  const take = (p: { label: string; n: string }) => {
    if (!picked.has(p.n)) picked.set(p.n, p.label);
  };

    // Langkah 3 di atas: loop atas keluaran model. `Array.isArray(modelSkills) ? modelSkills : []` mencegah galat bila model tidak mengirim array.
  // 1) butir keluaran model yang menunjuk skill profil
  for (const item of Array.isArray(modelSkills) ? modelSkills : []) {
    if (typeof item !== "string") continue;
    const n = norm(item);
    if (n.length < 2 || n.split(" ").length > 4) continue;
        // Tiga cara cocok: sama persis, skill profil termuat di butir model, atau butir model termuat di skill profil
        // (mis. model menulis "Python" dan profil "Python 3"). Panjang minimal 3 mencegah cocok palsu pada skill 1-2 huruf.
    const hit = profile.find((p) => p.n === n || (p.n.length >= MIN_FREE_TEXT_LENGTH && hasWord(n, p.n)) || (n.length >= MIN_FREE_TEXT_LENGTH && hasWord(p.n, n)));
    if (hit) take(hit);
  }

    // Langkah 4 di atas: loop atas skill profil terhadap teks lowongan yang sudah dinormalkan (`hay`).
  // 2) skill profil yang disebut lowongan
  const hay = norm(jobText);
  for (const p of profile) {
    if (p.n.length >= MIN_FREE_TEXT_LENGTH && hasWord(hay, p.n)) take(p);
  }

    // Spread `[...picked.values()]` mengubah iterator Map menjadi array biasa; `slice(0, max)` memotong ke batas.
  return [...picked.values()].slice(0, max);
}

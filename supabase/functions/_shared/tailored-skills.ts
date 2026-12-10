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
  /**
   * Normalisasi teks supaya perbandingan tidak peka huruf besar, tanda baca, dan spasi ganda: huruf kecil, karakter selain a-z, 0-9, `+`, `#`, `.` jadi spasi, spasi beruntun dirapatkan, spasi ujung dibuang.
   * Contoh: `norm("Node.js, C++ & SQL")` menghasilkan `"node.js c++ sql"`.
   * Kalau diubah: bila `+ # .` tidak dipertahankan, "c++" menjadi "c" dan "node.js" menjadi "node js" sehingga tidak lagi cocok dengan skill profil.
   */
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
  // Istilah kosong tidak pernah cocok.
  if (!term) return false;
  // Posisi awal pencarian berikutnya.
  let from = 0;
  // Ulangi sampai ada kecocokan utuh atau istilah tidak ditemukan lagi.
  for (;;) {
    // Cari kemunculan istilah mulai dari posisi `from`.
    const i = hay.indexOf(term, from);
    // Tidak ditemukan lagi: bukan kata utuh di mana pun.
    if (i < 0) return false;
    // Karakter tepat sebelum kemunculan (spasi bila di awal teks).
    const before = i > 0 ? hay[i - 1] : " ";
    // Karakter tepat sesudah kemunculan (spasi bila di akhir teks).
    const after = i + term.length < hay.length ? hay[i + term.length] : " ";
    // Kata utuh bila di tepinya tidak menempel huruf atau angka lain; tepi diperiksa hanya bila ujung istilah sendiri huruf atau angka.
    if (!(isAlnum(term[0]) && isAlnum(before)) && !(isAlnum(term[term.length - 1]) && isAlnum(after))) return true;
    // Kemunculan ini potongan kata lain: lanjut cari mulai satu posisi sesudahnya.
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
/**
 * Konsep: keluaran model tidak dipercaya mentah. Daftar "Skill yang Disorot" selalu irisan dengan skill profil kandidat (memakai ejaan profil); kalimat persyaratan dari lowongan tidak pernah masuk.
 * Contoh: model menjawab `["Python", "Memiliki kemampuan komunikasi yang baik", "SQL"]`, profil `["Python 3", "SQL", "Figma"]`, teks lowongan menyebut Figma, hasil: `["Python 3", "SQL", "Figma"]` (kalimat persyaratan dibuang, Figma ditambah karena disebut lowongan).
 * Bila gagal: profil kosong atau tidak ada irisan menghasilkan larik kosong; penelepon menampilkan tanpa bagian skill.
 * Kalau diubah: bila irisan dengan profil dihilangkan, kalimat seperti "Memiliki kemampuan komunikasi yang baik" tampil sebagai skill (temuan uji produksi 21 November 2026).
 */
export function selectTailoredSkills(
  // Keluaran model (bentuk tidak dipercaya, bisa bukan larik).
  modelSkills: unknown,
  // Daftar skill dari profil pengguna (sumber kebenaran ejaan).
  profileSkills: readonly string[],
  // Teks lowongan (judul, deskripsi, requirements) untuk mencari skill profil yang disebut.
  jobText: string,
  // Batas jumlah skill yang dikembalikan (bawaan 8).
  max = 8,
): string[] { // Tipe kembalian: larik teks (`string[]`).
    // Bentuk `{ label, n }`: `label` = ejaan asli di profil (dipakai di hasil), `n` = bentuk normalisasi (untuk dibandingkan).
  const profile: { label: string; n: string }[] = [];
  // Himpunan bentuk normal yang sudah masuk, untuk membuang duplikat.
  const seen = new Set<string>();
    // Langkah 1: bersihkan skill profil. `typeof raw === "string" ? raw.trim() : ""` menolak nilai non-string.
  // Telusuri tiap skill profil.
  for (const raw of profileSkills) {
    // Ambil teks skill (bukan teks diabaikan) dan buang spasi ujung.
    const label = typeof raw === "string" ? raw.trim() : "";
    // Bentuk normalnya.
    const n = norm(label);
    // Lewati skill terlalu pendek atau sudah pernah masuk.
    if (n.length < 2 || seen.has(n)) continue;
    // Catat sudah masuk.
    seen.add(n);
    // Simpan ejaan asli dan bentuk normalnya.
    profile.push({ label, n });
  }
  // Profil tanpa skill: tidak ada yang bisa disorot.
  if (profile.length === 0) return [];

    // `picked` : Map dari bentuk normalisasi ke label profil. Map mempertahankan urutan penambahan dan menjamin tidak ada duplikat.
  // Peta bentuk normal ke label profil; urutan penambahan dipertahankan.
  const picked = new Map<string, string>();
  // Fungsi bantu: tambahkan skill terpilih bila belum ada.
  const take = (p: { label: string; n: string }) => {
    // Tambahkan hanya sekali per skill.
    if (!picked.has(p.n)) picked.set(p.n, p.label);
  };

    // Langkah 3 di atas: loop atas keluaran model. `Array.isArray(modelSkills) ? modelSkills : []` mencegah galat bila model tidak mengirim array.
  // 1) butir keluaran model yang menunjuk skill profil
  // Telusuri tiap butir keluaran model (bukan larik dianggap kosong).
  for (const item of Array.isArray(modelSkills) ? modelSkills : []) {
    // Lewati butir yang bukan teks.
    if (typeof item !== "string") continue;
    // Normalkan butir.
    const n = norm(item);
    // Lewati butir terlalu pendek atau lebih dari empat kata (kemungkinan kalimat, bukan nama skill).
    if (n.length < 2 || n.split(" ").length > 4) continue;
        // Tiga cara cocok: sama persis, skill profil termuat di butir model, atau butir model termuat di skill profil
        // (mis. model menulis "Python" dan profil "Python 3"). Panjang minimal 3 mencegah cocok palsu pada skill 1-2 huruf.
    const hit = profile.find((p) => p.n === n || (p.n.length >= MIN_FREE_TEXT_LENGTH && hasWord(n, p.n)) || (n.length >= MIN_FREE_TEXT_LENGTH && hasWord(p.n, n)));
    // Ada skill profil yang cocok: masukkan ke hasil.
    if (hit) take(hit);
  }

    // Langkah 4 di atas: loop atas skill profil terhadap teks lowongan yang sudah dinormalkan (`hay`).
  // 2) skill profil yang disebut lowongan
  // Normalkan teks lowongan.
  const hay = norm(jobText);
  // Telusuri tiap skill profil.
  for (const p of profile) {
    // Skill panjang minimal 3 karakter yang disebut sebagai kata utuh di lowongan ikut dipilih.
    if (p.n.length >= MIN_FREE_TEXT_LENGTH && hasWord(hay, p.n)) take(p);
  }

    // Spread `[...picked.values()]` mengubah iterator Map menjadi array biasa; `slice(0, max)` memotong ke batas.
  return [...picked.values()].slice(0, max);
}

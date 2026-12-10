/**
 * ============================================================================================================
 * applicationFilters.ts  (src/lib/applicationFilters.ts)
 * ============================================================================================================
 *
 * PERAN FILE
 * Tiga hal kecil untuk halaman Lamaran Saya (/applications): (1) menyaring daftar lamaran berdasarkan kata kunci dan
 * status, (2) membaca "penanda hasil" (Wawancara, Tawaran, Ditolak) yang pengguna ketik di awal kolom catatan
 * `company_response`, dan (3) menyisipkan atau mengganti penanda itu ketika pengguna menekan tombol cepat.
 * Semuanya fungsi murni: masukan sama selalu menghasilkan keluaran sama, tanpa akses jaringan atau basis data.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh src/routes/applications.tsx:
 *  - filterApplications() di dalam useMemo daftar kartu (baris "filteredApps"),
 *  - extractOutcomeTag() untuk lencana di kartu papan (DraggableKanbanCard) dan untuk menandai tombol yang aktif,
 *  - applyOutcomePreset() + OUTCOME_PRESETS untuk deretan tombol "Hasil & Catatan Lamaran" di panel detail.
 * Data lamaran berasal dari tabel ai_applications (dibaca lewat src/services/aiApplicationService.ts), digabung dengan
 * tabel jobs (judul dan perusahaan). Tes: tests/gel6ApplicationTracking.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * filterApplications() mirip scope Eloquent: `Application::query()->when($status, fn($q) => $q->where('status', $status))
 * ->where(fn($q) => $q->where('jobs.title','like',"%$kata%")->orWhere(...))`, tetapi dikerjakan di memori browser pada array
 * yang sudah diunduh, bukan di MySQL. Cocok karena jumlah lamaran satu pengguna kecil.
 *
 * DAFTAR ISI
 * - OUTCOME_PRESETS / OutcomePreset : tiga penanda hasil yang dikenal.
 * - FilterableApp                   : bentuk minimal data lamaran yang dibutuhkan penyaring.
 * - extractOutcomeTag(text)         : baca penanda hasil di awal catatan.
 * - applyOutcomePreset(note, preset): pasang atau ganti penanda di awal catatan.
 * - filterApplications(apps, opts)  : saring berdasarkan status dan kata kunci.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kenapa penanda hasil disimpan sebagai teks di depan catatan, bukan kolom tersendiri di basis data?
 * J: Alasan pastinya tidak tercatat di kode; kemungkinan agar tidak perlu migrasi skema dan catatan bebas pengguna tetap
 *    bisa dipakai. Konsekuensinya penanda dikenali lewat awalan teks ("Wawancara:" dan sejenisnya), bukan lewat kolom.
 * T: Apa bedanya status "active" dengan "all" di filterApplications?
 * J: "all" tidak menyaring status sama sekali. "active" membuang hanya yang berstatus "closed" (lamaran yang sudah ditutup).
 *    Status lain, mis. "draft" atau "submitted", hanya lolos kalau cocok persis dengan teks status itu.
 * T: Kenapa pencarian tidak memakai query ke database?
 * J: Daftar lamaran sudah dimuat seluruhnya ke browser, jadi menyaring array lebih cepat dan tidak butuh request baru.
 *    Kelemahannya bila data sangat besar; untuk skala skripsi ini tidak menjadi masalah.
 */

/**
 * Utilitas murni untuk pencarian, penyaringan, dan penanda hasil akhir lamaran di halaman Lamaran Saya
 * (UX-P7-04 & UX-P7-06). Tanpa impor React/Supabase agar bisa diuji langsung dengan `node --test`.
 */

/**
 * OUTCOME_PRESETS: daftar penanda hasil yang dikenal, sekaligus urutan tombolnya di layar.
 *
 * `as const` membuat TypeScript memperlakukan array ini sebagai tuple baca-saja berisi literal persis
 * ("Wawancara", "Tawaran", "Ditolak"), bukan sekadar string[]. Efeknya, tipe di bawahnya bisa diturunkan otomatis.
 * Kalau diubah: menambah atau mengganti kata di sini otomatis menambah tombol di panel detail Lamaran Saya dan
 * mengubah penanda apa yang dikenali extractOutcomeTag. Kata yang sudah tersimpan di catatan lama dengan nama lama
 * tidak lagi dikenali sebagai penanda.
 */
export const OUTCOME_PRESETS = ["Wawancara", "Tawaran", "Ditolak"] as const;
/**
 * OutcomePreset: tipe gabungan ("Wawancara" | "Tawaran" | "Ditolak").
 * Sintaks `(typeof OUTCOME_PRESETS)[number]` dibaca: "ambil tipe dari konstanta OUTCOME_PRESETS, lalu ambil tipe elemen
 * di sembarang indeks angka". Jadi tipe ini selalu ikut berubah bila isi OUTCOME_PRESETS diubah, tanpa ditulis dua kali.
 */
export type OutcomePreset = (typeof OUTCOME_PRESETS)[number];

/**
 * FilterableApp: bentuk MINIMAL data lamaran yang dibutuhkan penyaring. Sengaja tidak memakai tipe AIApplicationData
 * penuh, supaya file ini tidak bergantung pada React/Supabase dan bisa dites sendirian. Semua properti opsional (`?`)
 * dan boleh null, karena baris dari basis data bisa kosong. Objek lamaran asli yang punya properti lebih banyak tetap
 * diterima (TypeScript hanya mensyaratkan properti yang disebut di sini cocok).
 * - status           : kolom ai_applications.status (draft, ready, submitted, follow_up, responded, closed).
 * - company_response : catatan bebas pengguna, boleh diawali penanda hasil.
 * - jobs             : data lowongan hasil join (judul dan perusahaan), setara relasi belongsTo di Eloquent.
 */
export interface FilterableApp {
  status?: string | null; // status lamaran
  company_response?: string | null; // catatan balasan perusahaan
  jobs?: { title?: string | null; company?: string | null } | null; // data lowongan (judul dan perusahaan)
}

/**
 * extractOutcomeTag: membaca penanda hasil (Wawancara, Tawaran, Ditolak) di AWAL catatan perusahaan.
 *
 * Parameter: companyResponse = isi kolom company_response (teks, null, atau undefined).
 * Nilai kembali: salah satu OutcomePreset bila catatan diawali penanda dengan benar, selain itu null.
 *
 * Langkah kerja
 * 1. `?? ""` (nullish coalescing) mengganti null/undefined dengan teks kosong; lalu `.trim()` membuang spasi tepi.
 * 2. Teks kosong -> null (tidak ada penanda).
 * 3. Untuk tiap kata di OUTCOME_PRESETS, penanda dianggap ada bila teks (a) sama persis dengan kata itu, atau
 *    (b) diawali "Kata:", atau (c) diawali "Kata -" (tanda hubung), atau (d) diawali "Kata" lalu spasi dan tanda pisah panjang (em dash).
 * 4. Kembalikan penanda pertama yang cocok; bila tidak ada yang cocok kembalikan null.
 *
 * Kasus tepi: "Wawancaranya besok" TIDAK dianggap penanda karena tidak diikuti ":" atau " -". Huruf besar kecil dibedakan
 * (startsWith peka huruf besar kecil), jadi "wawancara: ..." juga tidak dikenali. Tidak ada galat yang dilempar.
 * Efek samping: tidak ada.
 * Kalau diubah: menambah pemisah baru (mis. koma) berarti menambah satu kondisi di `if`. Menghapus kondisi `text === preset`
 * membuat catatan yang hanya berisi "Tawaran" tidak lagi dikenali. Urutan loop hanya berpengaruh bila dua penanda bisa
 * cocok sekaligus, yang tidak mungkin terjadi karena ketiga kata berawalan beda.
 */
export function extractOutcomeTag(companyResponse: string | null | undefined): OutcomePreset | null {
  // Rapikan catatan.
  const text = (companyResponse ?? "").trim();
  // Kosong: tidak ada tag.
  if (!text) return null;
  // `${preset}:` adalah template literal: nilai preset disisipkan ke dalam teks, mis. "Wawancara:".
  for (const preset of OUTCOME_PRESETS) {
    // Cocok bila persis preset, atau diawali "preset:", "preset -", atau "preset —".
    if (text === preset || text.startsWith(`${preset}:`) || text.startsWith(`${preset} -`) || text.startsWith(`${preset} —`)) {
      // Kembalikan preset yang cocok.
      return preset;
    }
  }
  // Tidak ada yang cocok: null.
  return null;
}

/**
 * applyOutcomePreset: menyisipkan atau mengganti penanda hasil di awal catatan, dipakai tombol cepat
 * Wawancara/Tawaran/Ditolak di panel detail lamaran.
 *
 * Parameter
 * - currentNote: isi catatan saat ini (boleh null/undefined/kosong).
 * - preset: penanda yang dipilih pengguna (salah satu OutcomePreset).
 * Nilai kembali: teks catatan baru (string), bentuk "Penanda: sisa catatan" atau hanya "Penanda" bila sisanya kosong.
 *
 * Langkah kerja
 * 1. Rapikan catatan lama (`?? ""` lalu trim).
 * 2. Catatan kosong -> kembalikan penanda saja.
 * 3. Cek apakah catatan lama sudah berpenanda (extractOutcomeTag). Bila belum -> "Penanda: catatan lama".
 * 4. Bila sudah berpenanda, buang kata penanda lamanya (slice sepanjang kata itu), lalu buang pemisah di depan sisa teks.
 * 5. Sisa ada -> "Penanda baru: sisa"; sisa kosong -> penanda baru saja.
 *
 * Kasus tepi: menekan penanda yang sama dua kali menghasilkan teks yang sama (idempoten). Mengganti "Tawaran: Gaji cocok"
 * dengan Ditolak menghasilkan "Ditolak: Gaji cocok".
 * Efek samping: tidak ada di sini. Pemanggil (applications.tsx) yang menyimpan hasilnya ke state dan ke basis data.
 * Kalau diubah: bila langkah 4 dihapus, penanda lama tidak terbuang dan catatan bisa jadi "Ditolak: Tawaran: ...".
 */
export function applyOutcomePreset(currentNote: string | null | undefined, preset: OutcomePreset): string {
  // Rapikan catatan saat ini.
  const raw = (currentNote ?? "").trim();
  // Kosong: catatan menjadi preset saja.
  if (!raw) return preset;
  // Tag yang sudah ada di catatan (bila ada).
  const existing = extractOutcomeTag(raw);
  // Belum ada tag: tambahkan di depan sebagai "preset: catatan".
  if (!existing) return `${preset}: ${raw}`;
  // Regex pada baris di bawah : ^ = awal teks; [...] = satu karakter dari kelompok ini (titik dua, spasi, tanda pisah
  // panjang (em dash), tanda hubung "-", yang terakhir ditaruh paling belakang agar dibaca sebagai karakter biasa, bukan rentang);
  // + = satu atau lebih berturut-turut. Jadi yang dibuang hanya pemisah di depan sisa catatan.
  const rest = raw.slice(existing.length).replace(/^[:\s—-]+/, "").trim();
  // Ada sisa catatan: "preset: sisa"; tanpa sisa: preset saja.
  return rest ? `${preset}: ${rest}` : preset;
}

/**
 * filterApplications: menyaring daftar lamaran berdasarkan status dan kata kunci. Bentuk padanan SQL-nya:
 *   SELECT * FROM ai_applications a JOIN jobs j ON j.id = a.job_id
 *   WHERE (status-sesuai) AND (j.title LIKE '%q%' OR j.company LIKE '%q%' OR a.company_response LIKE '%q%')
 *
 * Generic `<T extends FilterableApp>`: T adalah "tipe apa pun asal punya setidaknya bentuk FilterableApp". Hasilnya
 * bertipe T[] (bukan FilterableApp[]), jadi pemanggil tetap memperoleh objek lamaran lengkapnya, tidak terpotong.
 * `readonly T[]` berarti fungsi berjanji tidak mengubah array masukan (filter membuat array baru).
 *
 * Parameter
 * - apps: daftar lamaran.
 * - opts.query: kata kunci bebas (boleh kosong atau tidak diisi).
 * - opts.status: "all" (bawaan bila kosong), "active" (semua kecuali closed), atau nama status persis (mis. "draft").
 * Nilai kembali: array baru berisi lamaran yang lolos, urutan asli dipertahankan.
 *
 * Langkah kerja
 * 1. Normalkan kata kunci menjadi huruf kecil tanpa spasi tepi, dan status menjadi teks rapi (bawaan "all").
 * 2. Untuk tiap lamaran, terapkan aturan status: "active" menolak yang closed; status lain selain "all" menolak yang
 *    statusnya tidak sama persis; "all" tidak menolak apa pun.
 * 3. Bila kata kunci kosong, lamaran lolos.
 * 4. Bila ada kata kunci, gabungkan judul lowongan, perusahaan, dan catatan menjadi satu teks huruf kecil, lalu lolos
 *    hanya jika teks itu memuat kata kunci (`includes`, pencarian substring tidak peka huruf besar kecil).
 *
 * Kasus tepi: judul atau perusahaan yang null dianggap teks kosong (`?.` dan `?? ""`), jadi tidak melempar galat.
 * Pencarian mencocokkan potongan kata (mis. "tech" cocok dengan "Fintech"). Efek samping: tidak ada.
 * Kalau diubah: menghapus pemeriksaan status membuat filter status di halaman tidak berfungsi. Menambah field lain
 * ke dalam array `hay` (mis. ai_notes) membuat kolom itu ikut dicari; field itu perlu ditambahkan ke FilterableApp.
 */
export function filterApplications<T extends FilterableApp>(
  apps: readonly T[], // daftar lamaran
  opts: { query?: string; status?: string }, // opsi: kata kunci dan status
): T[] { // hasil: lamaran yang lolos saringan
  // Kata kunci huruf kecil.
  const q = (opts.query ?? "").trim().toLowerCase();
  // Status saringan (bawaan "all").
  const status = (opts.status ?? "all").trim();
  // Saring tiap lamaran.
  return apps.filter((app) => {
    // Status "active": semua kecuali yang ditutup.
    if (status === "active") {
      // Tolak yang berstatus closed.
      if (app.status === "closed") return false;
    // Status tertentu selain all:
    } else if (status && status !== "all") {
      // Tolak yang statusnya berbeda.
      if (app.status !== status) return false;
    }
    // Tanpa kata kunci: lolos.
    if (!q) return true;
    // Satu "jerami" teks gabungan (haystack) tempat kata kunci dicari. Array disambung dengan spasi supaya akhir satu
    // kolom dan awal kolom berikutnya tidak menyatu menjadi kata palsu.
    const hay = [app.jobs?.title ?? "", app.jobs?.company ?? "", app.company_response ?? ""]
      .join(" ") // gabung dengan spasi
      .toLowerCase(); // ubah ke huruf kecil
    // Lolos bila teks gabungan memuat kata kunci.
    return hay.includes(q);
  });
}

/**
 * onboardingChecklist.ts: menyusun checklist lima langkah untuk pengguna baru, lengkap dengan status selesai tiap
 * langkah yang dihitung dari data nyata akun.
 *
 * PERAN
 * Pengguna baru sering bingung harus mulai dari mana. Checklist ini memberi urutan tetap (lengkapi profil, unggah
 * CV, buat draf, setujui, pantau sampai terkirim), menandai mana yang sudah selesai, dan menunjuk SATU langkah
 * berikutnya. Fungsi `buildChecklist` murni: ia menerima "fakta" berupa angka/boolean dan mengembalikan struktur
 * untuk digambar. Tidak ada akses database dan tidak ada React di file ini.
 *
 * POSISI DI ALUR APPLIFY
 * - Fakta dikumpulkan di `src/routes/dashboard.tsx` (Beranda) dan `src/services/checklistService.ts` (untuk bilah
 *   "Langkah berikutnya" di halaman lain), lalu diberikan ke `buildChecklist`.
 * - Hasilnya digambar oleh kartu checklist di Beranda dan oleh `src/components/app/NextStepBar.tsx`
 *   (aturan tampil bilah ada di `src/lib/nextStepBar.ts`, yang memakai tipe dari file ini).
 * - Tes: `tests/onboardingChecklist.test.ts` dan `tests/nextStepBar.test.ts`.
 *
 * ANALOGI LARAVEL
 * Mirip kelas "ViewModel"/presenter yang mengubah beberapa hitungan (`$user->drafts()->count()`, dst.) menjadi daftar
 * langkah berstatus untuk Blade. `STEPS` setara config statis `config/onboarding.php`.
 *
 * DAFTAR ISI
 * - `ChecklistStepId`  : tipe id kelima langkah.
 * - `ChecklistFacts`   : masukan; fakta tentang akun.
 * - `ChecklistStep`    : satu langkah siap tampil (judul, detail, rute, teks tombol, status).
 * - `STEPS`            : data statis lima langkah.
 * - `stepDone`         : menentukan apakah sebuah langkah selesai.
 * - `Checklist`        : hasil akhir.
 * - `buildChecklist`   : fungsi utama.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa status langkah bertipe `boolean | null`, bukan boolean saja?"
 *    `null` berarti "belum diketahui" (data gagal dibaca). Dengan begitu langkah yang datanya gagal dimuat tidak
 *    salah ditampilkan sebagai "belum selesai" dan tidak dipilih sebagai langkah berikutnya.
 * 2. "Kenapa langkah 'Periksa dan setujui' otomatis selesai bila sudah ada lamaran terkirim?"
 *    Lamaran terkirim pasti pernah disetujui (human-in-the-loop). Jadi walau hitungan persetujuan gagal dibaca,
 *    langkahnya tetap dianggap selesai (lihat komentar di `stepDone`).
 * 3. "Apakah checklist ini menulis ke database?"
 *    Tidak. Hanya menghitung dari fakta yang diberikan.
 */

/**
 * Checklist lima langkah pengguna baru di Beranda (ON-01, catatan 41, 25 November 2026).
 *
 * Audit onboarding menemukan pengguna baru hanya melihat empat kartu "Langkah cepat" yang sejajar, tanpa urutan
 * dan tanpa tanda kemajuan. Pola daftar tugas (GOV.UK Design System, Task list) dan heuristik "visibility of system
 * status" (NN/g) dipakai di sini: setiap langkah punya status selesai dari data nyata akun, dan hanya ada satu
 * ajakan utama, yaitu langkah pertama yang belum selesai.
 *
 * TypeScript murni tanpa React supaya bisa diuji langsung oleh `node --test`.
 */

// Union tipe literal untuk id langkah. Dipakai sebagai `key` daftar di React dan sebagai penanda langkah yang
// disembunyikan pengguna (`hiddenStepId` di nextStepBar.ts).
export type ChecklistStepId = "profile" | "cv" | "draft" | "approve" | "sent";

/*
 * Fakta mentah tentang akun. Tipe `boolean | null` dan `number | null` memakai null untuk "belum diketahui".
 * `drafts` dan `sent` bertipe number biasa karena selalu bisa dihitung dari daftar lamaran yang sudah dimuat.
 */
export interface ChecklistFacts {
  /** Profil memenuhi syarat AI Apply (needsOnboarding false). null = belum diketahui. */
  profileComplete: boolean | null;
  /** profiles.resume_url terisi. null = belum diketahui. */
  hasResume: boolean | null;
  /** Jumlah draf lamaran AI (ai_applications) di akun. */
  drafts: number;
  /** Jumlah persetujuan yang sudah disetujui (approval_requests.status approved). null = belum diketahui. */
  approved: number | null;
  /** Jumlah lamaran yang benar-benar terkirim (dashboardStats sent). */
  sent: number;
}

/*
 * Satu langkah checklist yang siap digambar. `to` bertipe gabungan literal: hanya empat rute itu yang sah,
 * sehingga router TypeScript menolak typo path. `done` = true selesai, false belum, null belum diketahui.
 */
export interface ChecklistStep {
  id: ChecklistStepId; // kode langkah
  title: string; // judul langkah
  detail: string; // penjelasan langkah
  /** Rute tujuan tombol langkah ini. */
  to: "/profile" | "/jobs" | "/approvals" | "/applications";
  /** Teks tombol saat langkah ini menjadi langkah berikutnya. */
  cta: string;
  /** true selesai, false belum, null belum diketahui (data gagal dibaca). */
  done: boolean | null;
}

/*
 * Data statis kelima langkah, urutan array = urutan tampil. Tipenya `ChecklistStep` TANPA `done`
 * (`Omit<Tipe, "kunci">` = salin tipe lalu buang satu field); `done` ditambahkan nanti di `buildChecklist`.
 * `ReadonlyArray` = daftar yang tidak boleh diubah isinya.
 * Kalau diubah: urutan menentukan "langkah berikutnya" (yang pertama belum selesai). Menukar urutan langkah
 * mengubah ajakan utama di Beranda. Menambah langkah baru perlu ditambahkan juga ke `ChecklistStepId` dan ke
 * `switch` di `stepDone`, kalau tidak TypeScript akan mengeluh.
 */
const STEPS: ReadonlyArray<Omit<ChecklistStep, "done">> = [
  // Langkah 1: lengkapi profil.
  {
    id: "profile", // kode langkah
    title: "Lengkapi profil", // judul
    detail: "Nama, bidang kerja yang kamu tuju, skill, serta pendidikan atau pengalaman. Agen memakai profil ini untuk mencocokkan lowongan dan menyusun lamaran.", // penjelasan
    to: "/profile", // tujuan tombol
    cta: "Lengkapi profil", // teks tombol
  },
  // Langkah 2: unggah CV.
  {
    id: "cv", // kode langkah
    title: "Unggah CV PDF", // judul
    detail: "CV ini dilampirkan agen ke formulir lamaran. Unggahan yang sama juga bisa mengisi profilmu otomatis.", // penjelasan
    to: "/profile", // tujuan tombol
    cta: "Unggah CV", // teks tombol
  },
  // Langkah 3: buat draf dengan AI.
  {
    id: "draft", // kode langkah
    title: "Pilih lowongan, lalu buat draf dengan AI", // judul
    detail: "Buka menu Lowongan, pilih lowongan yang kamu mau, lalu tekan Lamar dengan AI. Agen menyusun CV dan surat lamaran khusus untuk lowongan itu.", // penjelasan
    to: "/jobs", // tujuan tombol
    cta: "Cari lowongan", // teks tombol
  },
  // Langkah 4: periksa dan setujui.
  {
    id: "approve", // kode langkah
    title: "Periksa dan setujui", // judul
    detail: "Draf masuk ke halaman Persetujuan. Tidak ada lamaran yang dikirim sebelum kamu menekan Setujui.", // penjelasan
    to: "/approvals", // tujuan tombol
    cta: "Buka Persetujuan", // teks tombol
  },
  // Langkah 5: pantau sampai terkirim.
  {
    id: "sent", // kode langkah
    title: "Pantau sampai terkirim", // judul
    detail: "Setelah kamu setujui, agen mengirim lamaran dan statusnya muncul di Lamaran Saya. Bila agen butuh jawabanmu, kartunya ada di Persetujuan.", // penjelasan
    to: "/applications", // tujuan tombol
    cta: "Lihat Lamaran Saya", // teks tombol
  },
];

/**
 * Menentukan status selesai satu langkah dari fakta akun.
 *
 * Parameter: `id` = langkah yang dinilai; `f` = fakta akun.
 * Nilai kembali: true (selesai), false (belum), null (belum diketahui).
 * Aturan per langkah:
 * - profile : mengikuti `f.profileComplete` apa adanya (bisa null).
 * - cv      : mengikuti `f.hasResume` (bisa null).
 * - draft   : selesai bila ada draf ATAU sudah ada lamaran terkirim (terkirim berarti pasti pernah ada draf).
 * - approve : selesai bila ada lamaran terkirim; bila tidak, ikuti hitungan persetujuan (null bila hitungan gagal).
 * - sent    : selesai bila ada lamaran terkirim.
 * Efek samping: tidak ada. `switch` menutup semua nilai `ChecklistStepId`, sehingga tidak ada `default`; bila id baru
 * ditambah tanpa cabang, TypeScript melaporkan fungsi tidak selalu mengembalikan nilai.
 * Kalau diubah: menghapus baris `if (f.sent > 0) return true;` membuat langkah "setujui" bisa tampil `null`/belum
 * walau lamaran sudah terkirim bila hitungan persetujuan gagal dibaca.
 */
function stepDone(id: ChecklistStepId, f: ChecklistFacts): boolean | null {
  switch (id) { // pilih cara menilai menurut langkah
    case "profile": // langkah profil
      return f.profileComplete; // selesai bila profil lengkap
    case "cv": // langkah CV
      return f.hasResume; // selesai bila CV sudah ada
    case "draft": // langkah draf
      return f.drafts > 0 || f.sent > 0; // selesai bila ada draf atau sudah ada yang terkirim
    case "approve": // langkah persetujuan
      // Lamaran yang sudah terkirim pasti pernah disetujui, walau hitungan persetujuan gagal dibaca.
      if (f.sent > 0) return true;
      return f.approved === null ? null : f.approved > 0; // belum diketahui bila jumlah persetujuan tidak terbaca, selain itu selesai bila ada yang disetujui
    case "sent": // langkah terkirim
      return f.sent > 0; // selesai bila ada yang terkirim
  }
}

/*
 * Hasil akhir yang dibaca tampilan. `doneCount` hanya menghitung langkah yang pasti selesai (true), `next` adalah
 * langkah PERTAMA yang pasti belum selesai (false), `complete` true hanya bila SEMUA langkah pasti selesai.
 */
export interface Checklist {
  steps: ChecklistStep[]; // daftar langkah beserta status selesainya
  /** Jumlah langkah selesai (yang belum diketahui tidak dihitung). */
  doneCount: number;
  total: number; // jumlah seluruh langkah
  /** Langkah pertama yang belum selesai; null bila semua selesai. Langkah yang belum diketahui tidak dipilih. */
  next: ChecklistStep | null;
  /** true bila semua langkah selesai: checklist boleh disembunyikan. */
  complete: boolean;
}

/**
 * Menyusun checklist lengkap dari fakta akun.
 *
 * Parameter: `f` = fakta akun (`ChecklistFacts`).
 * Nilai kembali: `Checklist` (daftar langkah berstatus, jumlah selesai, total, langkah berikutnya, penanda lengkap).
 *
 * Langkah kerja:
 * 1. Salin tiap langkah statis dan tambahkan `done` hasil `stepDone` (`{ ...s, done }` = spread: salin semua
 *    properti `s`, lalu tambah/timpa `done`).
 * 2. Hitung langkah yang pasti selesai (`done === true`; null TIDAK dihitung).
 * 3. Cari langkah pertama yang `done === false`. Langkah `null` dilewati supaya data yang gagal dibaca tidak
 *    dijadikan ajakan utama. `?? null` mengubah hasil `undefined` (tidak ketemu) menjadi `null`.
 * 4. `complete` true hanya bila semua langkah selesai (jadi satu langkah `null` membuat checklist belum "lengkap").
 *
 * Kasus tepi: semua langkah selesai -> `next` null, `complete` true (checklist boleh disembunyikan). Semua langkah
 * `null` -> `doneCount` 0, `next` null, `complete` false.
 * Efek samping: tidak ada; `STEPS` tidak diubah (yang dimodifikasi adalah salinan).
 *
 * Kalau diubah: mengganti `s.done === false` menjadi `!s.done` membuat langkah `null` ikut terpilih sebagai langkah
 * berikutnya. Mengganti `=== true` menjadi `!== false` membuat langkah `null` terhitung selesai.
 */
export function buildChecklist(f: ChecklistFacts): Checklist {
  const steps = STEPS.map((s) => ({ ...s, done: stepDone(s.id, f) })); // tambahkan status selesai ke tiap langkah
  const doneCount = steps.filter((s) => s.done === true).length; // hitung langkah yang pasti selesai
  const next = steps.find((s) => s.done === false) ?? null; // langkah berikutnya: yang pertama belum selesai (false), null bila tidak ada
  return { steps, doneCount, total: steps.length, next, complete: doneCount === steps.length }; // hasil lengkap: lengkap bila semua langkah selesai
}

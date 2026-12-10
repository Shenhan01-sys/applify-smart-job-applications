/*
 * helpContent.ts - semua teks halaman Bantuan (/bantuan) disimpan di sini sebagai data, bukan ditulis di JSX.
 *
 * PERAN
 * Berkas ini hanya berisi konstanta: daftar langkah cara kerja, teks bagian Ekstensi Browser, langkah pasang
 * ekstensi uji, glosarium, dan tanya jawab (FAQ). Tidak ada logika tampilan. Komponen lain membacanya lalu
 * menggambar teks itu. Satu-satunya logika adalah satu cabang kecil pada FAQ kuota draf (lihat HELP_EXTRA_FAQ).
 *
 * ANALOGI LARAVEL
 * Mirip berkas bahasa `lang/id/bantuan.php` atau seeder berisi array konten: teks dipisahkan dari tampilan, jadi
 * mengubah kalimat cukup di sini tanpa menyentuh file Blade/komponen.
 *
 * POSISI DI ALUR APPLIFY
 * - Dibaca oleh: src/routes/bantuan.tsx (HELP_EXTENSION, HELP_EXTENSION_STEPS, HELP_EXTENSION_NOTES),
 *   src/components/help/HelpSteps.tsx (HELP_STEPS), src/components/help/HelpGlossary.tsx (HELP_GLOSSARY dan
 *   HELP_EXTRA_GLOSSARY), src/components/help/HelpFaq.tsx (HELP_FAQ dan HELP_EXTRA_FAQ).
 * - Memanggil: hanya isByokUiEnabled dari src/lib/appConfig.ts.
 * - Tidak ada panggilan jaringan dan tidak ada akses database.
 *
 * DAFTAR ISI FILE
 * - HelpStep, HelpExtensionStep, HelpTerm : bentuk (interface) data.
 * - HELP_STEPS            : lima langkah dari profil sampai menekan Setujui.
 * - HELP_EXTENSION        : judul dan paragraf bagian Ekstensi Browser.
 * - HELP_EXTENSION_STEPS  : enam langkah memasang ekstensi uji dari berkas zip.
 * - HELP_EXTENSION_NOTES  : catatan penting pemasangan.
 * - HELP_GLOSSARY / HELP_EXTRA_GLOSSARY : istilah dan artinya.
 * - HELP_FAQ / HELP_EXTRA_FAQ           : pertanyaan dan jawaban.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa teks tidak ditulis langsung di komponen?"
 *    Jawab: supaya kalimat bisa diubah tanpa menyentuh tampilan, dan supaya tes bisa membaca array ini langsung
 *    (tests/bantuan.test.ts memeriksa jumlah langkah, jumlah istilah, dan janji bahwa tidak ada lamaran dikirim
 *    sebelum Setujui).
 * 2. "Kenapa ada HELP_FAQ dan HELP_EXTRA_FAQ, glosarium juga dobel?"
 *    Jawab: alasan pastinya tidak tercatat di kode; kemungkinan daftar awal dijaga tes jumlah butirnya sehingga
 *    butir baru ditaruh di daftar tambahan. Di layar keduanya digabung (HelpFaq dan HelpGlossary memakai spread
 *    array) jadi pengguna melihat satu daftar.
 * 3. "Apa yang terjadi bila VITE_ENABLE_BYOK_UI diubah?"
 *    Jawab: jawaban FAQ kuota draf berganti antara versi dengan dan tanpa kalimat soal API key sendiri. Nilainya
 *    dihitung sekali saat modul ini pertama dimuat, bukan tiap render.
 * 4. "Kenapa teks token ekstensi menulis 8 jam?"
 *    Jawab: angka itu diketik manual di teks; nilai sebenarnya ada di EXTENSION_TOKEN_TTL_SECONDS (8 * 60 * 60)
 *    di src/lib/extensionConnect.ts. Bila TTL diubah, teks di sini harus diubah juga secara manual.
 *
 * CATATAN GAYA: tes menolak em dash dan tanda seru di berkas teks Bantuan, jadi kalimat ditulis tanpa keduanya.
 */

// isByokUiEnabled() = membaca flag build VITE_ENABLE_BYOK_UI (true/false) lewat import.meta.env Vite. Dipakai satu kali, di HELP_EXTRA_FAQ,
// untuk memutuskan apakah FAQ boleh menyebut fitur memakai API key sendiri (BYOK = bring your own key). `.ts` ditulis eksplisit di path impor
// karena berkas ini juga dibaca langsung oleh tes Node (node --test), yang mewajibkan ekstensi.
import { isByokUiEnabled } from "../../lib/appConfig.ts";
/** Teks halaman Bantuan. Tanpa em dash dan tanpa tanda seru, supaya nada tetap tenang. */

/**
 * Bentuk satu langkah cara kerja.
 * `interface` = deskripsi bentuk objek di TypeScript (hanya ada saat kompilasi; mirip anotasi tipe/DTO di PHP).
 * - title  : judul pendek langkah.
 * - detail : penjelasan satu atau dua kalimat.
 */
export interface HelpStep {
  title: string;
  detail: string;
}

/**
 * Lima langkah cara kerja Applify, ditampilkan sebagai daftar bernomor di bagian "Cara kerja" halaman Bantuan.
 *
 * Tipe `readonly HelpStep[]` = array yang tidak boleh dimodifikasi (push/sort ditolak saat kompilasi).
 * Dipakai oleh HelpSteps.tsx (`HELP_STEPS.map(...)`) dengan `title` sebagai key React, jadi judul antar langkah harus unik.
 * Jumlahnya dijaga tes (tests/bantuan.test.ts: tepat 5 langkah), dan langkah terakhir wajib menyatakan bahwa tidak ada lamaran
 * terkirim sebelum pengguna menekan Setujui di halaman Persetujuan (janji human-in-the-loop).
 * Kalau diubah: menambah atau mengurangi langkah membuat tes jumlah gagal; menukar urutan mengubah nomor yang dilihat pengguna.
 */
export const HELP_STEPS: readonly HelpStep[] = [
  {
    title: "Lengkapi profil",
    detail: "Isi nama, posisi, dan skill. Agen memakai data ini untuk menyusun lamaran.",
  },
  {
    title: "Unggah CV PDF",
    detail: "Simpan CV di kartu CV untuk Dilampirkan. Agen melampirkan berkas ini saat mengisi formulir.",
  },
  {
    title: "Cari lowongan",
    detail: "Buka halaman Lowongan, lalu pilih lowongan yang cocok.",
  },
  {
    title: "Buat draf lamaran dengan AI",
    detail: "Tekan Lamar dengan AI, lalu Buat draf dengan AI. Draf masih berupa usulan.",
  },
  {
    title: "Periksa dan tekan Setujui",
    detail: "Baca draf di halaman Persetujuan. Tidak ada lamaran yang dikirim sebelum kamu menekan Setujui di halaman Persetujuan.",
  },
];

/**
 * Teks bagian "Ekstensi Browser" di halaman Bantuan: judul, tiga paragraf penjelasan (intro, use, stop), dan judul untuk sub-bagian
 * pasang ekstensi serta catatan penting.
 *
 * `as const` di akhir objek = TypeScript memperlakukan setiap nilai sebagai teks literal yang tidak bisa diubah (bukan sekadar `string`),
 * dan semua properti menjadi `readonly`. Dibaca oleh bantuan.tsx lewat `HELP_EXTENSION.title`, `.intro`, `.use`, `.stop`,
 * `.installTitle`, `.installIntro`, dan `.notesTitle`.
 * Penting: bagian `stop` menerangkan bahwa ekstensi berhenti bila ada CAPTCHA atau kolom wajib yang belum terjawab, lalu pengguna
 * menekan Kirim Sekarang di panel ekstensi; ini selaras dengan perilaku ekstensi yang berhenti sebelum kirim pada kasus itu.
 */
export const HELP_EXTENSION = {
  title: "Ekstensi Browser",
  intro: "Ekstensi Browser hanya dipakai di Chrome atau Edge di laptop. Ekstensi tidak bisa dipasang di HP.",
  use: "Ekstensi membantu mengisi formulir pada portal yang mewajibkan masuk dengan akunmu sendiri, seperti JobStreet, Glints, Kalibrr, dan Dealls.",
  stop: "Ekstensi mengisi formulir lalu mengirimnya sesudah kamu menyetujui. Bila situs menampilkan CAPTCHA atau ada kolom wajib yang belum terjawab, ekstensi berhenti. Kamu menyelesaikannya lalu menekan Kirim Sekarang di panel ekstensi.",
  installTitle: "Cara memasang ekstensi uji",
  installIntro:
    "Ekstensi belum ada di toko Chrome. Selama masa uji, pasang dari berkas zip dengan enam langkah berikut. Langkahnya sama di Chrome dan Edge.",
  notesTitle: "Catatan penting",
} as const;

/**
 * Bentuk satu langkah pasang ekstensi.
 * - title  : judul langkah.
 * - detail : isi langkah.
 * - link   : opsional (tanda `?`). Bila "download", bantuan.tsx menambah tombol unduh zip di akhir langkah; bila "settings", menambah tautan ke
 *            bagian Ekstensi Browser di halaman Pengaturan. Tipenya union literal: hanya dua nilai itu yang diterima kompilator.
 */
export interface HelpExtensionStep {
  title: string;
  detail: string;
  /** Tautan yang ditampilkan di akhir langkah: unduhan zip, atau bagian Ekstensi Browser di Pengaturan. */
  link?: "download" | "settings";
}

/**
 * Enam langkah memasang ekstensi uji dari berkas zip (mode pengembang di Chrome/Edge).
 *
 * Dibaca oleh bantuan.tsx (`HELP_EXTENSION_STEPS.map`). Jumlahnya dijaga tes (tepat 6) dan `HELP_EXTENSION.installIntro` menyebut "enam langkah".
 * Nama berkas zip ada di EXTENSION_DOWNLOAD_HREF (src/lib/extensionConnect.ts). Langkah ke-3 menulis ID ekstensi tetap sebagai cara
 * pengguna memastikan folder yang dimuat benar; bila ID paket berubah, teks ini harus diperbarui manual.
 * Kalau diubah: menambah/mengurangi langkah tanpa mengubah kata "enam langkah" di installIntro membuat teks tidak cocok dengan daftar.
 */
/** Langkah pasang paket UAT dari zip. Berkasnya: `EXTENSION_DOWNLOAD_HREF` di `src/lib/extensionConnect.ts`. */
export const HELP_EXTENSION_STEPS: readonly HelpExtensionStep[] = [
  {
    title: "Unduh dan ekstrak zip",
    detail:
      "Tekan tombol Unduh ekstensi (zip). Setelah selesai, ekstrak berkasnya. Di Windows, klik kanan berkas zip lalu pilih Extract All. Di Mac, klik dua kali berkas zip.",
    link: "download",
  },
  {
    title: "Buka halaman ekstensi",
    detail:
      "Ketik chrome://extensions di kolom alamat Chrome, atau edge://extensions di Edge, lalu tekan Enter. Nyalakan Mode pengembang (Developer mode) di kanan atas.",
  },
  {
    title: "Muat ekstensi",
    detail:
      "Klik Muat yang belum dikemas (Load unpacked). Pilih folder hasil ekstrak yang langsung berisi berkas manifest.json (jangan pilih berkas zip, folder Downloads, atau folder yang masih membungkus folder lain). Kartu Applify Form Copilot akan muncul dengan ID ikojbhmbbaignmlkcdailnbnekneplkj. Bila ID berbeda, jangan lanjut dan hubungi peneliti.",
  },
  {
    title: "Sematkan ikon Applify",
    detail: "Klik ikon puzzle di toolbar peramban, lalu klik ikon pin di samping Applify Form Copilot.",
  },
  {
    title: "Hubungkan ekstensi di Applify",
    detail: "Buka Pengaturan lalu klik Hubungkan Ekstensi Chrome/Edge. Bila ekstensinya terpasang, sambungan langsung jadi tanpa menyalin token dan diperbarui otomatis selama Applify terbuka.",
    link: "settings",
  },
  {
    title: "Bila ekstensi tidak menjawab: tempel token",
    detail: "Salin token yang muncul di Pengaturan. Klik ikon Applify di toolbar untuk membuka panel samping, tempel token di kolom token, lalu tekan Hubungkan Ekstensi.",
  },
];

/**
 * Catatan penting pemasangan ekstensi (lima butir): jangan hapus folder hasil ekstrak, peringatan mode pengembang itu wajar, arti galat manifest,
 * ekstensi hanya untuk laptop, dan cara memperbarui versi. Ditampilkan sebagai daftar di bawah langkah pasang oleh bantuan.tsx.
 */
export const HELP_EXTENSION_NOTES: readonly string[] = [
  "Jangan hapus atau pindahkan folder hasil ekstrak. Chrome membaca ekstensi langsung dari folder itu, jadi ekstensi berhenti bekerja bila folder hilang.",
  "Chrome atau Edge mungkin menampilkan peringatan tentang mode pengembang. Itu wajar untuk versi uji.",
  "Bila Chrome menulis \"Manifest file is missing or unreadable\" atau \"Could not load manifest\", folder yang dipilih salah. Buka folder hasil ekstrak, pastikan manifest.json terlihat langsung di dalamnya, lalu pilih folder itu. Bila masih gagal, kirim tangkapan layar galatnya ke peneliti.",
  "Ekstensi hanya untuk laptop. Chrome dan Edge di HP tidak bisa memasangnya.",
  "Untuk versi baru, hapus ekstensi lama di halaman ekstensi, ekstrak zip baru ke folder baru, lalu ulangi langkah 3.",
];

/**
 * Bentuk satu entri glosarium: `term` = istilah, `meaning` = artinya dalam bahasa awam.
 */
export interface HelpTerm {
  term: string;
  meaning: string;
}

/**
 * Enam istilah inti glosarium (ATS, Ekstensi Browser, Antrean, Kuota draf, Persetujuan, Token ekstensi). Digabung dengan HELP_EXTRA_GLOSSARY oleh HelpGlossary.tsx.
 * Jumlahnya dijaga tes (tepat 6). Teks "berlaku 8 jam" untuk token ekstensi harus sama dengan EXTENSION_TOKEN_TTL_SECONDS di src/lib/extensionConnect.ts.
 */
export const HELP_GLOSSARY: readonly HelpTerm[] = [
  {
    term: "ATS atau situs karier perusahaan",
    meaning: "Sistem yang dipakai perusahaan untuk menerima dan menyaring lamaran, misalnya Greenhouse atau Lever.",
  },
  {
    term: "Ekstensi Browser",
    meaning: "Program kecil di Chrome atau Edge yang membantu Applify mengisi formulir di portal yang butuh akunmu.",
  },
  {
    term: "Antrean atau daftar tugas agen",
    meaning: "Daftar pekerjaan yang menunggu giliran dijalankan agen.",
  },
  {
    term: "Kuota draf",
    meaning: "Jumlah draf AI yang masih bisa kamu buat dalam sebulan.",
  },
  {
    term: "Persetujuan",
    meaning: "Halaman tempat kamu memeriksa draf, lalu memilih Setujui atau Tolak.",
  },
  {
    term: "Token ekstensi",
    meaning: "Kunci pendek dari Pengaturan yang menyambungkan ekstensi di laptop ke akun Applify-mu, berlaku 8 jam.",
  },
];

/**
 * Lima butir tanya jawab dasar, berbentuk "kenapa lamaran belum terkirim": belum menekan Setujui, menunggu giliran antrean, agen sedang mengisi
 * situs karier, menunggu Ekstensi Browser, dan jalur email belum siap.
 *
 * Tipe `readonly { question: string; answer: string }[]` = array objek dengan bentuk ditulis langsung (tanpa interface). Digabung dengan
 * HELP_EXTRA_FAQ oleh HelpFaq.tsx. Jumlahnya dijaga tes (tepat 5). Daftar situs yang diisi ekstensi di jawaban ke-4 harus selaras dengan
 * pembagian jalur kirim di src/lib/applyChannel.ts (tes extensionFirstAts memeriksa teks ini).
 */
export const HELP_FAQ: readonly { question: string; answer: string }[] = [
  {
    question: "Kamu belum menekan Setujui",
    answer: "Tanpa persetujuan di halaman Persetujuan, agen tidak mengirim lamaran.",
  },
  {
    question: "Lamaran masih menunggu giliran",
    answer: "Pekerjaan ada di daftar tugas agen. Agen mengerjakan beberapa tugas sekaligus menurut urutan masuk, jadi tugasmu mungkin menunggu giliran sebentar.",
  },
  {
    question: "Agen sedang mengisi lowongan di situs karier perusahaan",
    answer: "Lowongan Greenhouse atau Workable diisi dan dikirim agen di server. Agen juga bisa menunggu kode keamanan dari emailmu.",
  },
  {
    question: "Lowongan portal menunggu Ekstensi Browser",
    answer: "Portal seperti JobStreet, Glints, Kalibrr, dan Dealls diisi ekstensi di laptop, lalu dikirim sesudah kamu menyetujui. Bila situs menampilkan CAPTCHA atau ada kolom wajib yang belum terjawab, ekstensi berhenti. Kamu menyelesaikannya lalu menekan Kirim Sekarang di panel ekstensi. Lowongan Ashby, Lever, dan SmartRecruiters juga langsung dikerjakan ekstensi, karena situs itu sering menampilkan CAPTCHA ke agen server.",
  },
  {
    question: "Kirim lewat email belum siap",
    answer: "Jalur email menunggu Gmail terhubung dan persetujuanmu. Surat yang dikirim adalah draf yang sudah kamu setujui.",
  },
];

/**
 * Istilah tambahan (Agen, Draf lamaran). Ditampilkan sesudah HELP_GLOSSARY pada daftar yang sama; pemisahan dua array ini hanya soal urutan penulisan,
 * bukan dua daftar berbeda di layar.
 */
export const HELP_EXTRA_GLOSSARY: readonly HelpTerm[] = [
  {
    term: "Agen",
    meaning: "Program asisten otomatis di server Applify yang menyiapkan isian formulir dan mengirim hanya sesudah kamu menyetujuinya.",
  },
  {
    term: "Draf lamaran",
    meaning: "Rancangan surat lamaran buatan AI yang belum dikirim dan masih bisa kamu sunting sebelum diajukan ke Persetujuan.",
  },
];

/**
 * Enam butir tanya jawab tambahan (kuota draf, ekstensi belum tersambung, label Eksperimental, token kedaluwarsa, kartu tidak bisa dipindah ke Terkirim,
 * lowongan tanpa tautan pendaftaran). Digabung dengan HELP_FAQ oleh HelpFaq.tsx.
 *
 * Hal yang perlu dipahami: butir pertama memakai ekspresi kondisional `isByokUiEnabled() ? "...A..." : "...B..."` (ternary, seperti `@if/@else` satu baris).
 * Ekspresi itu dievaluasi SEKALI saat modul dimuat, jadi jawaban FAQ ditentukan flag build saat itu juga.
 * Kalau diubah: mengganti `isByokUiEnabled()` dengan nilai tetap menghilangkan penyembunyian BYOK; tes byokHidden memeriksa bahwa jawaban tidak menyebut
 * API key ketika flag mati. Butir "Eksperimental" disebut tes jobsPagePolish (harus memuat kata Workday).
 */
export const HELP_EXTRA_FAQ: readonly { question: string; answer: string }[] = [
  {
    question: "Kuota draf bulanan sudah habis",
    // REQ-049: kunci API sendiri (BYOK) hanya disebut bila fiturnya ditampilkan (VITE_ENABLE_BYOK_UI).
    answer: isByokUiEnabled()
      ? "Paket Free mendapat 10 draf per bulan dan paket Pro 100 draf per bulan. Kamu tetap bisa melamar sendiri dari tautan lowongan, menunggu awal bulan, atau memakai API key sendiri jika tersedia."
      : "Paket Free mendapat 10 draf per bulan dan paket Pro 100 draf per bulan. Kamu tetap bisa melamar sendiri dari tautan lowongan atau menunggu awal bulan.",
  },
  {
    question: "Ekstensi Browser belum tersambung",
    answer: "Buka halaman Pengaturan bagian Ekstensi Browser lalu klik Hubungkan Ekstensi Chrome/Edge. Ekstensi yang terpasang tersambung otomatis. Hanya bila ekstensi tidak menjawab, salin token yang muncul lalu tempel di panel ekstensi Chrome atau Edge di laptopmu.",
  },
  {
    question: "Lowongan berlabel Eksperimental",
    answer: "Label itu muncul pada lowongan di sistem ATS perusahaan besar (Workday, iCIMS, Taleo, SuccessFactors). Formulirnya berlangkah banyak, jadi ekstensi mungkin tidak bisa mengisinya penuh. Bila ada kolom yang kosong, isi sendiri atau lamar langsung di situs perusahaan.",
  },
  {
    question: "Panel ekstensi bilang token tidak sah atau sudah kedaluwarsa",
    answer: "Token ekstensi berlaku 8 jam. Buka Applify, masuk ke Pengaturan, klik Hubungkan Ekstensi Chrome/Edge. Ekstensi yang terpasang tersambung otomatis tanpa menyalin token, dan sambungan diperbarui sendiri selama Applify terbuka di browser yang sama. Di halaman Persetujuan, tombol Hubungkan ulang ekstensi pada kartu tugas melakukan hal yang sama. Hanya bila ekstensi tidak menjawab, salin token baru lalu tempel di panel ekstensi dan tekan Hubungkan Ekstensi.",
  },
  {
    question: "Kartu tidak bisa dipindah ke kolom Terkirim",
    answer: "Kolom Terkirim hanya diisi otomatis sesudah agen atau pengiriman email berhasil mengirim lamaran, agar catatan bukti pengiriman tetap akurat.",
  },
  {
    question: "Lowongan tidak punya tautan pendaftaran",
    answer: "Sebagian lowongan hanya mencantumkan email HRD atau formulir khusus. Buka rincian lowongan untuk melihat apakah tersedia jalur Kirim lewat Email.",
  },
];

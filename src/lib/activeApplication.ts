/**
 * ============================================================================================================
 * activeApplication.ts  (src/lib/activeApplication.ts)
 * ============================================================================================================
 *
 * PERAN FILE
 * Sisi tampilan (frontend) dari aturan "satu lowongan hanya boleh punya satu lamaran aktif per pengguna".
 * Aturan ini ditegakkan di server oleh Edge Function generate-application (supabase/functions/_shared/active-application.ts)
 * dan oleh indeks unik di basis data. File ini hanya menjawab dua pertanyaan untuk layar: (1) boleh tidak tombol
 * "Buat draf baru" ditampilkan, dan (2) teks apa yang dipakai untuk memberi tahu pengguna. Tidak ada panggilan jaringan
 * dan tidak ada state di sini, jadi isinya fungsi murni dan dua konstanta teks.
 *
 * POSISI DI ALUR APPLIFY
 * Pengguna menekan "Lamar dengan AI" di halaman /jobs -> jendela AIApplyModal (src/components/AIApplyModal.tsx) memeriksa
 * apakah sudah ada draf untuk lowongan itu. Bila sudah ada, modal memakai canStartNewDraft() untuk memutuskan menampilkan
 * tombol draf baru atau teks ACTIVE_APPLICATION_HINT. Bila server mengembalikan lamaran lama (permintaan ganda), modal
 * menampilkan toast REUSED_DRAFT_NOTICE. Service pemanggil server: src/services/aiApplicationService.ts
 * (createDraftWithAnalysis, field `reused`). Tes: tests/activeApplication.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Mirip aturan validasi `unique:applications,job_id,user_id` di Laravel yang dijaga dua lapis: FormRequest (server) dan
 * unique index di MySQL. File ini setara dengan pesan error dan logika "sembunyikan tombol" di view Blade, bukan
 * penegak aturannya. Menghapus pemeriksaan di sini tidak membuka celah data ganda, karena server tetap menolak.
 *
 * DAFTAR ISI
 * - canStartNewDraft(status)   : true hanya bila lamaran terakhir berstatus "closed".
 * - REUSED_DRAFT_NOTICE        : teks toast saat server mengembalikan lamaran lama.
 * - ACTIVE_APPLICATION_HINT    : teks penjelasan saat tombol draf baru disembunyikan.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kenapa hanya status "closed" yang membolehkan draf baru?
 * J: Definisi "aktif" di sistem ini adalah status apa pun selain closed (draft, ready, submitted, follow_up, responded).
 *    Pengguna yang ingin mengulang harus menutup lamaran lama dulu lewat Ubah status di Lamaran Saya.
 * T: Apa yang terjadi bila status yang diterima null atau undefined?
 * J: `null === "closed"` bernilai false, jadi fungsi mengembalikan false: tombol draf baru tidak ditawarkan.
 *    Pilihan ini aman (lebih baik menolak kembaran daripada membuatnya).
 * T: Kalau fungsi ini dihapus dan tombol selalu tampil, apakah data jadi ganda?
 * J: Tidak. Edge Function dan indeks unik di basis data tetap menolak. Dampaknya hanya pengguna melihat tombol yang
 *    gagal bila ditekan, jadi UX memburuk tetapi data tetap benar.
 */

/**
 * Satu lowongan, satu lamaran aktif per pengguna (aturan yang sama dijaga Edge Function generate-application,
 * supabase/functions/_shared/active-application.ts). Aktif = status apa pun selain `closed`.
 *
 * TypeScript murni tanpa impor, supaya jalan di bawah `node --test`.
 */

/**
 * canStartNewDraft: apakah tombol "Buat draf baru" boleh ditawarkan untuk lowongan yang sudah punya lamaran?
 *
 * Parameter
 * - existingStatus: kolom `status` baris ai_applications milik pengguna untuk lowongan ini. Tipe
 *   `string | null | undefined` artinya boleh teks, boleh null (kolom kosong di basis data), boleh undefined
 *   (properti tidak ada). Tanda `|` di TypeScript disebut union type: "salah satu dari tipe-tipe ini".
 *
 * Nilai kembali: boolean. true bila dan hanya bila status persis sama dengan teks "closed".
 *
 * Langkah kerja
 * 1. Bandingkan status dengan "closed" memakai `===` (sama persis, termasuk huruf besar kecil).
 * 2. Kembalikan hasil perbandingan itu.
 *
 * Kasus tepi: status kosong, null, undefined, atau teks tak dikenal (misalnya "Closed" berhuruf besar) semuanya
 * menghasilkan false. Tidak ada galat yang dilempar.
 * Efek samping: tidak ada (fungsi murni, tidak mengubah apa pun).
 * Kalau diubah: bila `===` diganti `!==`, tombol draf baru justru muncul untuk lamaran yang masih aktif, lalu
 * server menolaknya dan mengembalikan lamaran lama. Bila "closed" diganti status lain, definisi "aktif" di frontend
 * tidak lagi sama dengan di server (CLOSED_STATUS di supabase/functions/_shared/active-application.ts).
 */
/** Draf baru untuk lowongan ini hanya boleh dibuat bila lamaran terakhirnya sudah ditutup. */
export function canStartNewDraft(existingStatus: string | null | undefined): boolean {
  // Hanya lamaran berstatus "closed" yang membolehkan draf baru; status lain (draft, ready, submitted, dan seterusnya) dianggap masih aktif.
  return existingStatus === "closed";
}

// REUSED_DRAFT_NOTICE dipakai di AIApplyModal.tsx: `if (reused) toast.info(REUSED_DRAFT_NOTICE)`. `reused` bernilai true
// bila Edge Function generate-application tidak membuat draf baru (tidak memanggil model AI, tidak memotong kuota),
// melainkan mengembalikan lamaran aktif yang sudah ada. toast = notifikasi kecil yang muncul sebentar di layar.
// Kalau diubah: hanya teks yang berubah. Teks ini juga dicek oleh tests/activeApplication.test.ts, jadi ubah tes bila perlu.
/** Toast saat server mengembalikan lamaran yang sudah ada sebagai ganti draf baru (permintaan ganda atau jendela lama). */
export const REUSED_DRAFT_NOTICE = "Lowongan ini sudah punya lamaran aktif, jadi yang itu ditampilkan dan kuota tidak terpakai.";

// ACTIVE_APPLICATION_HINT ditampilkan di AIApplyModal.tsx saat `!canStartNewDraft(application.status)`, yaitu ketika lamaran
// lama masih aktif. Teks ini menuntun pengguna ke jalan keluarnya: menutup lamaran lama dulu (Ubah status -> Ditutup).
// Pemisahan string ke baris kedua di bawah hanya soal tata letak kode, nilainya tetap satu kalimat utuh.
/** Penjelasan di jendela Lamar dengan AI saat lamaran aktif sudah ada dan tombol draf baru tidak ditawarkan. */
export const ACTIVE_APPLICATION_HINT =
  "Satu lowongan hanya punya satu lamaran aktif. Untuk membuat draf baru, ubah status lamaran ini menjadi Ditutup lewat Ubah status di Lamaran Saya."; // teks petunjuk di modal: satu lowongan hanya punya satu lamaran aktif

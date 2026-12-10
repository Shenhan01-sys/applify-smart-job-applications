/*
 * BERKAS: src/lib/reviewDeepLink.ts
 *
 * PERAN
 * Membuat "tautan dalam" (deep link) ke layar pemeriksaan satu persetujuan, yaitu alamat `/approvals?periksa=<id>`. Berkas
 * ini hanya berisi dua fungsi kecil: yang pertama menyaring parameter `periksa` dari alamat, yang kedua mencari
 * persetujuan yang cocok di daftar persetujuan yang masih menunggu keputusan.
 *
 * POSISI DI ALUR APPLIFY
 * 1. Pengguna menyelesaikan draf lamaran di modal "Lamar dengan AI" (src/components/AIApplyModal.tsx). Tombol
 *    "Periksa sekarang" di sana adalah `<Link to="/approvals" search={{ periksa: approvalId }}>`.
 * 2. Rute src/routes/approvals.tsx memakai validateReviewSearch sebagai `validateSearch` (penyaring parameter URL milik
 *    TanStack Router), sehingga hanya `periksa` yang bentuknya wajar yang lolos.
 * 3. Setelah daftar persetujuan termuat, sebuah useEffect di approvals.tsx memanggil findReviewTarget(); bila ketemu,
 *    layar periksa (modal Persetujuan) dibuka satu kali, lalu alamat dibersihkan.
 * Tombol Setujui tetap klik terpisah: tautan ini hanya MEMBUKA layar periksa, tidak menyetujui apa pun (human-in-the-loop).
 * - Tes: tests/reviewDeepLink.test.ts dan tes e2e approvals-deeplink.spec.
 *
 * ANALOGI LARAVEL/MYSQL
 * Seperti route `GET /approvals?periksa=abc` yang memakai `$request->validate(['periksa' => 'regex:/^[A-Za-z0-9-]{1,64}$/'])`
 * lalu `Approval::where('id', $id)->where('status', 'pending')->first()`; bedanya di sini pencarian dilakukan pada array
 * yang sudah ada di memori browser, bukan query database baru.
 *
 * DAFTAR ISI
 * - ReviewSearch: tipe parameter URL yang aman.
 * - ID: regex pola id yang diizinkan.
 * - validateReviewSearch(): penyaring parameter URL.
 * - findReviewTarget(): mencari persetujuan pending yang cocok dengan id.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa id divalidasi dengan regex?"
 *    Nilai di alamat bisa diketik siapa saja. Pola `[A-Za-z0-9-]` (huruf, angka, minus; cocok dengan format UUID),
 *    maksimal 64 karakter, membuang masukan aneh sebelum dipakai di mana pun.
 * 2. "Kenapa hanya status pending yang dibuka?"
 *    Persetujuan yang sudah disetujui, ditolak, atau kedaluwarsa tidak perlu diperiksa lagi; tautan lama yang basi
 *    tidak boleh membuka layar yang salah. Hasilnya null dan halaman hanya membersihkan alamat.
 * 3. "Apakah tautan ini bisa mengirim lamaran tanpa persetujuan?"
 *    Tidak. Hanya membuka layar periksa. Menyetujui adalah tindakan pengguna sendiri di layar itu.
 */
/**
 * [ReviewSearch]
 * Bentuk parameter pencarian halaman /approvals: satu properti opsional `periksa` (id persetujuan). `?` berarti boleh
 * tidak ada.
 */
// STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/reviewDeepLink.test.ts, e2e approvals-deeplink.spec) | E2E BELUM
/**
 * Tautan langsung ke layar pemeriksaan satu persetujuan: /approvals?periksa=<id> (REQ-051 Fase 1, 3 Des 2026).
 * Dipakai tombol "Periksa sekarang" di modal Lamar sesudah draf diajukan, supaya pengguna tidak perlu mencari
 * kartunya lagi. Hanya membuka layar periksa; menyetujui tetap klik terpisah di layar itu.
 */
export interface ReviewSearch {
  periksa?: string; // id persetujuan yang ingin dibuka
}

/**
 * Pola id yang diizinkan.
 * - `^` dan `$`: awal dan akhir teks (seluruh teks harus cocok);
 * - `[A-Za-z0-9-]`: satu karakter huruf besar atau kecil, angka, atau minus (minus di akhir kelas tidak berarti rentang);
 * - `{1,64}`: panjang 1 sampai 64 karakter.
 * Cocok dengan UUID (`xxxxxxxx-xxxx-...`) yang dipakai sebagai id persetujuan.
 * Kalau diubah: mempersempit (misalnya melarang minus) membuat semua UUID ditolak dan tombol "Periksa sekarang" tidak membuka apa-apa.
 */
const ID = /^[A-Za-z0-9-]{1,64}$/;

/**
 * Menyaring parameter URL menjadi ReviewSearch yang aman.
 * Parameter: `search`, objek hasil penguraian query string (kunci string, nilai apa saja).
 * Nilai kembali: `{ periksa: "<id>" }` bila `periksa` bertipe string dan lolos regex ID; selain itu `{}`.
 * Satu ekspresi ternary (`kondisi ? A : B`); `&&` dievaluasi lebih dulu daripada `?:`, jadi kondisinya adalah
 * "bertipe string DAN lolos regex". `ID.test(...)` hanya menghasilkan true/false (regex tanpa flag `g`, jadi tidak ada
 * efek samping antar-panggilan).
 */
export function validateReviewSearch(search: Record<string, unknown>): ReviewSearch {
  return typeof search.periksa === "string" && ID.test(search.periksa) ? { periksa: search.periksa } : {}; // ambil periksa hanya bila teks yang bentuknya id sah, selain itu objek kosong
}

/**
 * [findReviewTarget]
 * Mencari persetujuan yang akan dibuka layar periksanya.
 * Tipe generik `<T extends { id: string; status?: string | null }>`: fungsi bekerja untuk tipe apa saja yang punya `id`
 * string dan `status` opsional, dan nilai kembaliannya tetap bertipe T asli (jadi pemanggil tidak kehilangan field lain).
 * Parameter: `pending` (array persetujuan, `readonly` = tidak diubah fungsi ini), `id` (dari alamat; bisa undefined).
 * Nilai kembali: elemen pertama yang `id`-nya sama DAN `status === "pending"`, atau null.
 * Langkah:
 * 1. id kosong/undefined: null.
 * 2. `Array.prototype.find` mengembalikan elemen pertama yang cocok atau undefined; `?? null` mengubah undefined menjadi null.
 * Kalau diubah: bila syarat `status === "pending"` dihapus, tautan lama menuju persetujuan yang sudah selesai membuka
 * layar periksa yang tidak lagi bisa diputuskan.
 */
/** Persetujuan yang dibuka: hanya yang masih menunggu keputusan (status pending). Selain itu null. */
export function findReviewTarget<T extends { id: string; status?: string | null }>(pending: readonly T[], id: string | undefined): T | null {
  if (!id) return null; // tanpa id: tidak ada target
  return pending.find((p) => p.id === id && p.status === "pending") ?? null; // cari persetujuan pending dengan id itu, atau null
}

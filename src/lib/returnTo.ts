/**
 * returnTo.ts: aturan "tombol kembali" yang aman antar halaman (parameter URL `?dari=...`).
 *
 * PERAN
 * Kadang pengguna di layar Persetujuan (/approvals) harus pindah ke halaman lain untuk melengkapi sesuatu,
 * misalnya mengisi Data Pribadi di Pengaturan Agen. Supaya bisa kembali, halaman tujuan dibuka dengan
 * `?dari=persetujuan`. File ini memeriksa parameter itu dan menerjemahkannya menjadi tujuan nyata
 * (`/approvals`) dan label tombol, HANYA dari daftar tetap `RETURN_TARGETS`.
 *
 * POSISI DI ALUR APPLIFY
 * - Pengirim parameter: `src/components/ApprovalReviewModal.tsx` dan `src/components/AIApplyModal.tsx`
 *   (mereka membuat tautan dengan `search={{ dari: 'persetujuan' }}`).
 * - Penerima/pemeriksa: `src/routes/settings.tsx` dan `src/routes/automation-settings.tsx` memakai
 *   `validateReturnSearch` di opsi `validateSearch` rute TanStack Router.
 * - Penampil tombol: `src/components/ReturnLink.tsx` memanggil `returnTarget` lalu menggambar tautan.
 * - Tes: `tests/returnTo.test.ts`.
 *
 * ANALOGI LARAVEL
 * Mirip `redirect()->intended()` atau `back()` di Laravel, tetapi dengan daftar putih (whitelist): tujuan tidak
 * boleh berupa URL sembarang dari request, hanya kunci yang terdaftar. `validateReturnSearch` berperan seperti
 * rule validasi `Rule::in([...])` pada `$request->validate()`.
 *
 * DAFTAR ISI
 * - `RETURN_TARGETS`       : daftar tetap kunci -> { tujuan, label }. Saat ini hanya `persetujuan`.
 * - `ReturnKey`            : tipe gabungan kunci yang sah (sekarang hanya "persetujuan").
 * - `ReturnSearch`         : bentuk objek query `{ dari?: ReturnKey }`.
 * - `validateReturnSearch` : menyaring query mentah menjadi `ReturnSearch` yang aman.
 * - `returnTarget`         : mengubah `ReturnSearch` menjadi { to, label } atau null.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa tidak langsung `?kembali=/approvals` saja?"
 *    Itu membuka celah open redirect: penyerang membuat tautan `?kembali=https://situs-jahat.example` dan
 *    pengguna "kembali" ke situs penipu. Dengan daftar tetap, nilai bebas dari URL tidak pernah dipakai sebagai
 *    tujuan; yang dipakai hanya `to` yang ditulis di kode.
 * 2. "Apa gunanya `Object.prototype.hasOwnProperty.call` dan bukan `value in RETURN_TARGETS`?"
 *    Operator `in` ikut menghitung properti warisan, sehingga nilai seperti "toString" atau "__proto__" akan
 *    dianggap kunci sah. `hasOwnProperty` hanya menghitung kunci yang benar-benar ditulis di objek. Tes memeriksa
 *    kasus itu.
 * 3. "Apa arti `as const`?"
 *    TypeScript memperlakukan isi objek sebagai nilai literal yang tidak boleh berubah (`"/approvals"`, bukan
 *    sekadar `string`). Dari situ `keyof typeof RETURN_TARGETS` bisa menurunkan tipe `"persetujuan"` otomatis,
 *    jadi menambah tujuan baru cukup dengan menambah satu baris di daftar.
 */

/**
 * RETURN_TARGETS (rincian tambahan; penjelasan aslinya di blok bawah, penanda STATUS di atasnya):
 * Struktur: `{ <kunci>: { to: <path rute>, label: <teks tombol> } }`. Kunci inilah yang boleh muncul di `?dari=`.
 * `to` adalah path rute TanStack Router (bukan URL penuh), sehingga tidak mungkin menuju domain lain.
 * Menambah tujuan baru: tambahkan satu entri, mis. `{ profil: { to: "/profile", label: "Kembali ke Profil" } }`;
 * tipe `ReturnKey` ikut bertambah otomatis.
 * Kalau diubah: mengganti `to` memindahkan tujuan tombol "Kembali ke Persetujuan"; menghapus entri membuat
 * `?dari=persetujuan` diabaikan (tombol tidak tampil) karena tidak lolos `validateReturnSearch`.
 */
// STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/returnTo.test.ts) | E2E BELUM
/**
 * Jalan kembali sesudah pengguna dikirim ke halaman lain untuk melengkapi sesuatu (REQ-051 Fase 1, 3 Des 2026).
 * Contoh: dari layar persetujuan ke Pengaturan Agen untuk mengisi Data Pribadi, lalu kembali ke Persetujuan.
 * Tujuan kembali hanya dari daftar tetap ini, tidak pernah alamat bebas dari URL (mencegah open redirect).
 */
export const RETURN_TARGETS = {
  persetujuan: { to: "/approvals", label: "Kembali ke Persetujuan" }, // kembali ke halaman persetujuan
} as const; // as const: nilai dibaca sebagai konstanta

// Tipe turunan: `typeof RETURN_TARGETS` mengambil tipe nilai objek di atas, `keyof` mengambil gabungan nama
// kuncinya. Hasilnya saat ini sama dengan tipe literal "persetujuan".
export type ReturnKey = keyof typeof RETURN_TARGETS;

/**
 * Bentuk query string yang dikenali: hanya satu kunci, `dari`. Tanda `?` berarti opsional (boleh tidak ada).
 * Dipakai sebagai tipe hasil `validateSearch` di rute dan sebagai tipe prop `search` di `ReturnLink`.
 */
export interface ReturnSearch {
  dari?: ReturnKey; // kunci tujuan kembali (opsional)
}

/**
 * Rincian validateReturnSearch (komentar tambahan; ringkasan aslinya di blok bawah).
 * Parameter: `search` = objek query mentah dari router (nilainya `unknown`: bisa string, angka, null, apa saja).
 * Nilai kembali: `{ dari: <kunci sah> }` bila lolos, selain itu objek kosong `{}` (query lain ikut dibuang).
 * Langkah: (1) ambil `search.dari`; (2) pastikan bertipe string; (3) pastikan ia kunci milik sendiri dari
 * `RETURN_TARGETS`; (4) bila keduanya benar, kembalikan; bila tidak, `{}`.
 * Kasus tepi: "toString", "__proto__", URL penuh, angka, `null`, dan string kosong semuanya ditolak (tes
 * `tests/returnTo.test.ts`).
 * Efek samping: tidak ada (fungsi murni).
 * Kalau diubah: mengganti `hasOwnProperty.call(...)` dengan `value in RETURN_TARGETS` membuka celah kunci
 * warisan seperti "toString"; menghapus pengecekan `typeof value === "string"` membuat TypeScript mengeluh
 * karena `value` masih `unknown`, dan di runtime nilai non-string bisa lolos.
 */
/** Ambil `dari` dari query bila nilainya salah satu kunci RETURN_TARGETS; selain itu diabaikan. */
export function validateReturnSearch(search: Record<string, unknown>): ReturnSearch {
  const value = search.dari; // nilai parameter dari URL
  // Ini type guard + whitelist. `typeof value === "string"` mempersempit tipe dari `unknown` ke `string`.
  // `hasOwnProperty.call(obj, key)` dipanggil lewat `.call` supaya aman walau objeknya tidak punya method itu.
  // `a ? b : c` = operator ternary (seperti di PHP).
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(RETURN_TARGETS, value)
    // `value as ReturnKey` = type assertion: kita memberi tahu TypeScript bahwa string ini pasti kunci sah,
    // karena baris di atas sudah memeriksanya (assertion tidak mengubah nilai saat runtime).
    ? { dari: value as ReturnKey }
    : {}; // nilai tidak dikenal: objek kosong
}

/**
 * Mengubah hasil `validateReturnSearch` menjadi tujuan nyata untuk tombol kembali.
 * Parameter: `search` = objek `ReturnSearch`, boleh `null`/`undefined` (halaman dibuka tanpa query).
 * Nilai kembali: `{ to, label }` dari `RETURN_TARGETS`, atau `null` bila tidak ada `dari`. `ReturnLink` tidak
 * menggambar apa pun bila hasilnya `null`.
 * Kasus tepi: `search` null/undefined atau `{}` menghasilkan `null`.
 * Efek samping: tidak ada.
 * Kalau diubah: fungsi ini percaya bahwa `search.dari` sudah disaring `validateReturnSearch`. Kalau suatu saat
 * dipanggil dengan nilai mentah dari URL, `RETURN_TARGETS[...]` bisa bernilai undefined untuk kunci tak dikenal.
 */
export function returnTarget(search: ReturnSearch | null | undefined): (typeof RETURN_TARGETS)[ReturnKey] | null {
  // `search?.dari` = optional chaining: bila `search` null/undefined hasilnya undefined, bukan galat.
  // `(typeof RETURN_TARGETS)[ReturnKey]` di tipe kembalian = "tipe nilai di objek RETURN_TARGETS" (indexed access type).
  return search?.dari ? RETURN_TARGETS[search.dari] : null;
}

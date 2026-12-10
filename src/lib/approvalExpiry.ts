/**
 * approvalExpiry.ts : masa berlaku persetujuan lamaran (24 jam) dan teks-teks yang berhubungan dengannya.
 *
 * PERAN
 * Di Applify, lamaran hanya dikirim setelah pengguna menyetujuinya di halaman /approvals (human-in-the-loop). Persetujuan
 * itu punya batas waktu (`expires_at`). File ini menjadi satu-satunya tempat di frontend yang menulis angka batas itu,
 * serta menyediakan dua alat: menyaring persetujuan yang masih berlaku dan menulis keterangan masa berlaku di kartu.
 *
 * POSISI DI ALUR APPLIFY
 * - Sumber kebenaran: backend, `APPROVAL_TTL_MS = 24 * 60 * 60 * 1000` di `backend/services/approval-shared.ts`.
 *   Tes `tests/approvalExpiry.test.ts` menjaga angka frontend dan backend tetap sama.
 * - Dipakai oleh: `src/components/AIApplyModal.tsx` (teks "berlaku 24 jam"), `src/lib/outcomeActions.ts`,
 *   `src/lib/privacyContent.ts` (kebijakan privasi), `src/lib/emailApply.ts`, `src/routes/approvals.tsx`
 *   (keterangan di kartu), dan `src/routes/applications.tsx` (penyaring persetujuan yang masih berlaku).
 * - File ini tidak mengimpor apa pun (murni, bisa diuji dengan `node --test`).
 *
 * ANALOGI LARAVEL / MYSQL
 * Seperti konstanta `config('approval.ttl')` plus scope `Approval::query()->where('status','approved')->where('expires_at','>',now())`.
 * `liveApprovalIds` setara scope "masih berlaku", hanya saja dijalankan di memori pada daftar yang sudah dimuat, bukan di SQL.
 *
 * DAFTAR ISI
 * - `APPROVAL_VALID_HOURS`, `APPROVAL_VALID_TEXT` : angka 24 dan teks "24 jam".
 * - `liveApprovalIds(approvals, now)`             : himpunan id persetujuan yang masih berlaku.
 * - `STALE_APPROVAL_TEXT`                          : kalimat bila percobaan agen menunggu tetapi persetujuannya sudah tidak berlaku.
 * - `approvalExpiryNote(expiresAt, now)`           : keterangan "Berlaku sampai ..." atau "Masa berlaku habis ...".
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa angka 24 tidak diketik langsung di tiap teks?"
 *    Jawab: pernah ada teks yang masih menulis "berlaku 1 jam" padahal server memberi 24 jam (komentar lama di bawah).
 *    Satu konstanta mencegah teks yang saling bertentangan.
 * 2. "Kenapa `liveApprovalIds` tidak pernah melempar galat?"
 *    Jawab: data datang dari server dan bisa rusak. Fungsi ini memeriksa tipe tiap elemen dan melewati yang tidak lengkap,
 *    sehingga satu baris rusak tidak merusak seluruh halaman.
 * 3. "Kenapa waktu sekarang menjadi parameter (`now`)?"
 *    Jawab: agar bisa diuji dengan waktu palsu. Bawaannya `Date.now()`.
 */

// Alasan konstanta ini ada dijelaskan komentar lama tepat di bawah. Kalau diubah: harus ikut mengubah `APPROVAL_TTL_MS` di backend, kalau tidak
// teks di layar menyebut masa berlaku yang berbeda dari yang ditegakkan server (tes `approvalExpiry.test.ts` akan gagal).
/**
 * Masa berlaku persetujuan, satu-satunya tempat angkanya ditulis di frontend. Server memakai APPROVAL_TTL_MS =
 * 24 jam (backend/services/approval-shared.ts), dan tes tests/approvalExpiry.test.ts menjaga keduanya tetap sama.
 * Teks yang menyebut masa berlaku (jendela detail lamaran, modal Lamar dengan AI, panel email, kebijakan privasi)
 * harus memakai konstanta ini, bukan angka yang diketik sendiri (temuan Gemini 26 November 2026: jendela detail
 * masih menulis "berlaku 1 jam").
 */
export const APPROVAL_VALID_HOURS = 24;

// Template literal: tanda kutip balik dengan `${...}` menyisipkan nilai ke dalam teks. Hasilnya "24 jam".
/** "24 jam", untuk disisipkan ke kalimat. */
export const APPROVAL_VALID_TEXT = `${APPROVAL_VALID_HOURS} jam`;

/**
 * Mengumpulkan id persetujuan yang masih berlaku dari daftar yang dimuat.
 *
 * Parameter: `approvals` (`unknown`, daftar dari server), `now` (waktu dalam milidetik; bawaan `Date.now()`).
 * Nilai kembali: `Set<string>` (kumpulan id unik; `.has(id)` cepat untuk memeriksa keanggotaan).
 * Syarat "berlaku": `status === "approved"` DAN `expires_at` bisa dibaca sebagai tanggal DAN lebih besar dari `now`.
 * Kasus tepi: bukan array -> Set kosong; elemen bukan objek, tanpa id string, bukan status approved, atau `expires_at` rusak -> dilewati.
 * Efek samping: tidak ada.
 * Kalau diubah: mengganti `exp > now` menjadi `>=` hanya menggeser batas satu milidetik; menghapus syarat `status` membuat
 * persetujuan yang ditolak ikut dihitung berlaku.
 */
/**
 * Id persetujuan yang masih berlaku: sudah disetujui dan belum lewat expires_at. Hanya persetujuan seperti ini yang
 * masih bisa dijawab pertanyaannya, dimasukkan kodenya, atau dijalankan ulang; yang lain ada di Riwayat. Daftar yang
 * rusak, tanpa id, atau tanpa expires_at yang terbaca dianggap tidak berlaku, dan tidak pernah melempar galat.
 */
export function liveApprovalIds(approvals: unknown, now: number = Date.now()): Set<string> {
  // `new Set<string>()` = himpunan kosong berisi teks (generic `<string>` menetapkan tipe elemen).
  const ids = new Set<string>();
  // Penjaga: bila data bukan array (null, objek, dll.) kembalikan himpunan kosong, tidak melempar galat.
  if (!Array.isArray(approvals)) return ids;
  // Loop tiap elemen daftar. Elemen bertipe `unknown`, jadi diperiksa dulu sebelum dipakai.
  for (const a of approvals) {
    // Lewati elemen kosong atau bukan objek. `continue` = loncat ke elemen berikutnya.
    if (!a || typeof a !== "object") continue;
    // Type assertion `as`: memberi tahu TypeScript bentuk objek yang diharapkan. Tipe properti tetap `unknown` supaya diperiksa satu per satu.
    const row = a as { id?: unknown; status?: unknown; expires_at?: unknown };
    // Hanya baris dengan id berupa teks dan status "approved" yang diteruskan.
    if (typeof row.id !== "string" || row.status !== "approved") continue;
    // `Date.parse` mengubah teks tanggal (mis. "2026-12-04T10:00:00Z") menjadi milidetik; bila bukan teks atau tidak terbaca hasilnya `NaN`.
    const exp = typeof row.expires_at === "string" ? Date.parse(row.expires_at) : NaN;
    // `Number.isFinite` menyaring `NaN`. Persetujuan masuk himpunan hanya bila waktu kedaluwarsanya masih di masa depan.
    if (Number.isFinite(exp) && exp > now) ids.add(row.id);
  }
  // Kembalikan himpunan id persetujuan yang masih berlaku.
  return ids;
}

// Kalimat yang ditampilkan bila ada percobaan agen yang menunggu jawaban atau kode, tetapi persetujuannya sudah tidak berlaku
// (lihat juga komentar lama tepat di bawah).
/** Teks bila lamaran punya percobaan agen yang menunggu jawaban atau kode, tetapi persetujuannya sudah tidak berlaku. */
export const STALE_APPROVAL_TEXT =
  "Persetujuan untuk percobaan ini sudah kedaluwarsa atau ditutup, jadi pertanyaan, kode, dan langkahnya tidak bisa dilanjutkan lagi. Ajukan lagi ke Persetujuan supaya agen mengisi ulang."; // kalimat yang tampil bila persetujuan percobaan sudah kedaluwarsa atau ditutup

/**
 * Menulis keterangan masa berlaku untuk kartu persetujuan.
 *
 * Parameter: `expiresAt` (teks tanggal dari `expires_at`, atau apa saja), `now` (bawaan `Date.now()`).
 * Nilai kembali: "Berlaku sampai 5 Des 10.30" bila masih berlaku, "Masa berlaku habis 4 Des 10.30" bila sudah lewat,
 * atau `null` bila tanggal kosong/rusak (kartu tidak menampilkan keterangan).
 * Efek samping: tidak ada. Format tanggal mengikuti pengaturan bahasa Indonesia (`id-ID`) browser.
 * Kalau diubah: mengganti `t > now` mengubah kapan kalimat berganti dari "Berlaku sampai" ke "Masa berlaku habis".
 */
// STATUS UAT-016: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat016UnverifiedCards.test.ts) | E2E BELUM
/**
 * Keterangan masa berlaku di kartu. Kartu yang masih di tab Menunggu sesudah kedaluwarsa (kirim belum terkonfirmasi) dulu menulis
 * "Berlaku sampai 30 Nov" untuk tanggal yang sudah lewat, yang membingungkan: kartunya terlihat masih bisa dijalankan.
 * Tanggal yang sudah lewat ditulis "Masa berlaku habis ...". Waktu rusak atau kosong tidak menghasilkan teks.
 */
export function approvalExpiryNote(expiresAt: unknown, now: number = Date.now()): string | null {
  // Ubah expiresAt (teks tanggal) menjadi milidetik; NaN bila bukan teks.
  const t = typeof expiresAt === "string" ? Date.parse(expiresAt) : NaN;
  // Bukan tanggal yang valid: tidak ada catatan (null).
  if (!Number.isFinite(t)) return null;
  // `toLocaleString("id-ID", opsi)` memformat tanggal menurut adat Indonesia. Opsi: tanggal (`day`), bulan singkat (`month: "short"`),
  // jam dan menit dua digit. Hasilnya mis. "5 Des, 10.30" (bentuk tepat tergantung peramban).
  const when = new Date(t).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  // Ternary: waktu kedaluwarsa di masa depan -> "Berlaku sampai"; sudah lewat -> "Masa berlaku habis".
  return t > now ? `Berlaku sampai ${when}` : `Masa berlaku habis ${when}`;
}

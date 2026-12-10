/*
 * ===========================================================================
 * approvalDraft.ts : menyimpan draf surat lamaran yang sedang diedit pengguna di /approvals
 * ===========================================================================
 *
 * PERAN FILE
 * Di jendela "Tinjau Lamaran" pengguna boleh mengedit surat lamaran (cover letter) buatan AI sebelum menekan Setujui.
 * Kalau jendelanya tertutup tidak sengaja atau halaman dimuat ulang, hasil editannya jangan hilang. File ini menyimpan
 * editan itu di sessionStorage browser, satu draf per approval (per id persetujuan), dan membacanya kembali saat
 * jendela dibuka lagi. Semua fungsi menerima "penyimpanan" sebagai parameter, jadi bisa diuji dengan penyimpanan palsu
 * di memori (tests/approvalDraft.test.ts) tanpa browser.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh src/components/ApprovalReviewModal.tsx: readApprovalDraft saat komponen dibuat dan saat id
 *     persetujuan berganti, saveApprovalDraft setiap kali pengguna mengetik atau menutup jendela, clearApprovalDraft
 *     sesudah Setujui, Tolak, atau Buang draf.
 *   - File ini tidak memanggil apa pun di server: draf hanya hidup di browser pengguna sampai tab ditutup.
 *   - Surat yang akhirnya dikirim = versi di layar (termasuk editan), dikirim lewat automationApi.approveApplication.
 *
 * ANALOGI LARAVEL/MYSQL
 * Mirip `session()->put('draft.'.$id, $teks)` di Laravel, tetapi disimpan di browser (bukan di server) dan hilang saat
 * tab ditutup. Bukan database: tidak ada tabel dan tidak ada query.
 *
 * DAFTAR ISI
 *   ApprovalDraftStorage : bentuk minimal "penyimpanan" (getItem, setItem, removeItem)
 *   approvalDraftKey     : membuat kunci penyimpanan per id persetujuan
 *   browserSessionStorage: mengambil window.sessionStorage dengan aman (tidak ada = null)
 *   readApprovalDraft    : baca draf, atau surat asli bila tidak ada draf
 *   saveApprovalDraft    : simpan editan, atau hapus draf bila sama dengan asli/kosong
 *   clearApprovalDraft   : hapus draf
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kenapa sessionStorage, bukan localStorage atau database?
 * J: Draf bersifat sementara dan hanya relevan selama pengguna meninjau lamaran itu. sessionStorage hilang saat tab
 *    ditutup (tidak menumpuk), dan tidak perlu endpoint atau kolom baru. Alasan pastinya tidak tercatat di kode;
 *    kemungkinan juga agar teks surat tidak tersimpan permanen di browser bersama.
 * T: Apa yang terjadi bila penyimpanan browser diblokir (mode privat, kebijakan perusahaan)?
 * J: Setiap fungsi dibungkus try/catch. Membaca jatuh ke surat asli, menyimpan dan menghapus mengembalikan false.
 *    Aplikasi tetap jalan, hanya fitur "draf tersimpan" yang tidak aktif.
 * T: Kenapa draf kosong atau sama dengan surat asli tidak disimpan?
 * J: Draf sama dengan asli berarti tidak ada editan yang perlu dipulihkan. Draf kosong dianggap salah ketik: memulihkan
 *    surat kosong lalu Setujui hampir pasti bukan maksud pengguna (lihat komentar di readApprovalDraft).
 */

/**
 * Bentuk minimal penyimpanan kunci-nilai yang dibutuhkan file ini. `window.sessionStorage` memenuhi bentuk ini, begitu
 * pula penyimpanan palsu di tes. Dengan begitu fungsi di bawah tidak terikat pada browser (pola yang disebut
 * dependency injection: ketergantungan dioper lewat parameter, bukan dipanggil langsung).
 */
export interface ApprovalDraftStorage {
  getItem(key: string): string | null; // baca nilai menurut kunci, null bila tidak ada
  setItem(key: string, value: string): void; // simpan nilai menurut kunci
  removeItem(key: string): void; // hapus nilai menurut kunci
}

/**
 * Kunci penyimpanan per persetujuan, misalnya `applify:approval-draft:<id>`. Awalan `applify:` mencegah bentrok
 * dengan data situs lain di domain yang sama. Template literal (tanda kutip balik) menyisipkan `${approvalId}`.
 * Kalau diubah: draf lama yang tersimpan dengan kunci lama tidak ditemukan lagi (hilang secara efektif).
 */
export const approvalDraftKey = (approvalId: string): string => `applify:approval-draft:${approvalId}`;

/**
 * Mengambil sessionStorage browser dengan aman.
 * Nilai kembali: objek penyimpanan, atau null bila tidak ada `window` (mis. dijalankan di Node saat tes) atau bila
 * browser melempar galat saat sessionStorage disentuh. Mengakses sessionStorage bisa melempar SecurityError bila
 * pengguna memblokir penyimpanan, itulah alasan try/catch di sini.
 * Efek samping: tidak ada. Tidak diekspor: hanya dipakai sebagai nilai bawaan parameter di fungsi bawah.
 */
function browserSessionStorage(): ApprovalDraftStorage | null {
  try { // coba akses sessionStorage (bisa melempar galat di mode privat)
    // Di server (tanpa window) tidak ada storage: null; selain itu sessionStorage browser.
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch { // galat akses storage
    // Anggap tidak ada storage.
    return null;
  }
}

/*
 * readApprovalDraft
 * Tujuan: mengembalikan teks surat yang harus ditampilkan di editor: draf tersimpan bila ada, jika tidak surat asli.
 * Parameter: approvalId = id persetujuan; original = surat asli dari server; storage = penyimpanan (bawaan: sessionStorage
 *   browser; `= browserSessionStorage()` adalah nilai bawaan parameter, dievaluasi hanya bila argumen tidak diberikan
 *   atau undefined. Mengoper null berarti "tanpa penyimpanan" dan TIDAK memicu nilai bawaan).
 * Nilai kembali: string.
 * Langkah: (1) ambil nilai di kunci persetujuan itu, (2) bila ada dan bukan hanya spasi, pakai; (3) selain itu surat asli.
 * Kasus tepi: penyimpanan null atau melempar galat -> surat asli.
 * Efek samping: tidak ada (hanya membaca).
 * Kalau diubah: menghapus `saved.trim()` membuat draf spasi/kosong ikut dipulihkan sehingga editor tampil kosong.
 */
/** Read one approval's draft; blocked storage falls back to the saved letter. */
export function readApprovalDraft(
  approvalId: string, // id persetujuan
  original: string, // teks surat asli dari server
  storage: ApprovalDraftStorage | null = browserSessionStorage(), // storage; bawaannya sessionStorage browser
): string { // hasil: teks surat (draf tersimpan atau yang asli)
  try { // coba baca draf
    // `storage?.getItem(...)`: tanda tanya titik = bila storage null, hasilnya undefined (tanpa galat).
    // Padanan PHP: $storage?->getItem(...) (null-safe operator).
    const saved = storage?.getItem(approvalDraftKey(approvalId));
    // Draf kosong tidak dipulihkan: Setujui dengan surat kosong hampir pasti bukan maksud pengguna.
    return saved && saved.trim() ? saved : original;
  } catch { // galat saat membaca
    // Kembali ke surat asli.
    return original;
  }
}

/*
 * saveApprovalDraft
 * Tujuan: menyimpan editan pengguna sebagai draf, tetapi hanya bila memang ada editan yang berarti.
 * Parameter: approvalId, draft = teks surat di editor sekarang, original = surat asli server, storage (seperti di atas).
 * Nilai kembali: true bila operasi penyimpanan berhasil (termasuk saat sengaja menghapus draf), false bila tidak ada
 *   penyimpanan atau penyimpanan melempar galat (mis. kuota penuh atau diblokir).
 * Langkah: (1) tanpa penyimpanan -> false; (2) draft sama dengan asli ATAU kosong/spasi -> hapus kunci (draf basi
 *   dibersihkan); (3) selain itu setItem; (4) true.
 * Efek samping: menulis atau menghapus satu entri sessionStorage.
 * Dipakai ApprovalReviewModal.updateCoverLetterDraft: hasil true/false menjadi state `draftSaved` (indikator
 *   "draf tersimpan" di layar).
 * Kalau diubah: bila kondisi `draft === original` dihapus, surat yang tidak diedit pun tersimpan sebagai draf. Jika
 *   surat asli di server kelak berubah, draf lama itu yang akan dipulihkan dan menimpa versi baru (draf basi).
 */
/** Save only edits; matching the original removes a stale draft. Returns whether storage succeeded. */
export function saveApprovalDraft(
  approvalId: string, // id persetujuan
  draft: string, // teks surat yang sedang disunting
  original: string, // teks surat asli dari server
  storage: ApprovalDraftStorage | null = browserSessionStorage(), // storage; bawaannya sessionStorage browser
): boolean { // hasil: true bila berhasil disimpan atau dihapus
  try { // coba tulis ke storage
    // Tanpa storage tidak ada yang bisa disimpan: false.
    if (!storage) return false;
    // Cabang if/else satu baris tanpa kurung kurawal: baris ini hapus draf, baris `else` di bawahnya simpan draf.
    if (draft === original || !draft.trim()) storage.removeItem(approvalDraftKey(approvalId));
    // Selain itu simpan draf di bawah kunci persetujuan ini.
    else storage.setItem(approvalDraftKey(approvalId), draft);
    // Berhasil.
    return true;
  } catch { // galat saat menulis
    // Gagal: false.
    return false;
  }
}

/*
 * clearApprovalDraft
 * Tujuan: menghapus draf satu persetujuan. Dipanggil ApprovalReviewModal sesudah Setujui, sesudah Tolak, saat jendela
 *   ditutup tanpa editan, dan saat pengguna memilih membuang draf.
 * Parameter: approvalId, storage (bawaan sessionStorage browser).
 * Nilai kembali: true bila terhapus (atau memang tidak ada), false bila tanpa penyimpanan atau galat penyimpanan.
 * Efek samping: menghapus satu entri sessionStorage.
 * Kalau diubah: bila pemanggilan setelah Setujui dihapus, draf lama tetap tersimpan dan muncul lagi bila id yang sama
 *   dibuka kembali di tab itu.
 */
/** Remove a draft after approve/reject or when the user explicitly discards it. */
export function clearApprovalDraft(
  approvalId: string, // id persetujuan
  storage: ApprovalDraftStorage | null = browserSessionStorage(), // storage; bawaannya sessionStorage browser
): boolean { // hasil: true bila berhasil
  try { // coba hapus
    // Tanpa storage tidak ada yang dihapus: false.
    if (!storage) return false;
    // Hapus draf milik persetujuan ini.
    storage.removeItem(approvalDraftKey(approvalId));
    // Berhasil.
    return true;
  } catch { // galat saat menghapus
    // Gagal: false.
    return false;
  }
}

/*
 * ===========================================================================
 * inAppNotifications.ts : fungsi bantu untuk lonceng notifikasi di dalam aplikasi
 * ===========================================================================
 *
 * PERAN FILE
 * Aplikasi punya lonceng notifikasi (ikon bel) di sidebar dan header. Komponen lonceng mengambil daftar notifikasi dari
 * server secara berkala. File ini berisi tipe data notifikasi dan empat fungsi murni yang dipakai komponen itu:
 * menggabungkan permintaan yang berbarengan, memformat angka lencana, menyaring tautan agar aman, dan memperbarui
 * status "sudah dibaca" di layar tanpa menunggu server.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil src/components/app/InAppNotificationsBell.tsx (dipasang oleh AppShell).
 *   - Daftar notifikasi datang dari automationApi.getInAppNotifications() -> GET /api/notifications/in-app di backend.
 *   - Menandai terbaca ke server dikerjakan komponen lewat automationApi.markInAppNotificationsRead; applyReadLocally
 *     hanya memperbarui salinan di layar. Klik satu notifikasi: layar diperbarui dulu, server menyusul. Tombol "tandai
 *     semua": server dulu, baru layar diperbarui.
 *
 * ANALOGI LARAVEL/MYSQL
 * Mirip fitur Notifications di Laravel ($user->notifications, $user->unreadNotifications, markAsRead()). Di sini sisi
 * server yang menyimpan tabelnya; file ini hanya bagian tampilan: menghitung angka belum dibaca dan memperbarui salinan
 * lokal secara optimistis (optimistic update: layar diperbarui dulu, server menyusul).
 *
 * DAFTAR ISI
 *   InAppNotification, InAppNotificationsResponse : tipe data
 *   shareInflight         : membungkus fungsi async agar permintaan yang berjalan dipakai bersama
 *   formatUnreadBadge     : angka belum dibaca -> teks lencana ("99+" atau null)
 *   safeNotificationHref  : hanya menerima tautan rute internal
 *   applyReadLocally      : menandai notifikasi terbaca di salinan lokal
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kenapa tautan notifikasi disaring dengan safeNotificationHref?
 * J: Tautan datang dari data server dan diklik pengguna. Bila berisi alamat luar (https://situs-lain atau //situs-lain)
 *    pengguna bisa dilempar keluar aplikasi. Fungsi ini hanya meloloskan rute yang diawali satu garis miring.
 * T: Untuk apa shareInflight?
 * J: Lonceng dipasang dua kali (sidebar desktop dan header mobile, salah satunya disembunyikan CSS). Tanpa pembagian,
 *    tiap siklus polling memanggil server dua kali. Dengan shareInflight, panggilan kedua ikut menunggu hasil panggilan
 *    pertama yang masih berjalan.
 * T: Kenapa applyReadLocally tidak mengubah objek lama?
 * J: State React tidak boleh diubah langsung (immutable). Fungsi ini membuat objek baru (spread `...`) supaya React
 *    mendeteksi perubahan dan menggambar ulang.
 */

/**
 * Helper murni untuk pusat notifikasi in-app (`U5-P1-01`).
 */

/**
 * Satu notifikasi seperti dikirim server. `read_at` null = belum dibaca. `href` = tujuan klik (rute internal) atau
 * null. `event` = jenis kejadian (kode dari server). `created_at` = teks tanggal ISO.
 */
export interface InAppNotification {
  id: string; // id notifikasi
  event: string; // kode peristiwa
  title: string; // judul
  body: string; // isi pesan
  href: string | null; // tujuan tautan, null bila tidak ada
  read_at: string | null; // waktu dibaca, null bila belum dibaca
  created_at: string; // waktu dibuat
}

/**
 * Jawaban GET /api/notifications/in-app: daftar notifikasi (`items`), jumlah yang belum dibaca (`unreadCount`),
 * dan penanda opsional `migrationPending` (tanda `?` = boleh tidak ada; dugaan: server memberi tahu bahwa tabel
 * notifikasinya belum dimigrasi, namun arti pastinya diputuskan di backend, bukan di file ini).
 */
export interface InAppNotificationsResponse {
  items: InAppNotification[]; // daftar notifikasi
  unreadCount: number; // jumlah yang belum dibaca
  migrationPending?: boolean; // true bila tabel notifikasi belum ada di database
}

/*
 * shareInflight : "single-flight". Penjelasan lengkap.
 * Tujuan: bila fungsi async yang dibungkus dipanggil lagi SELAMA panggilan sebelumnya belum selesai, panggilan baru
 *   tidak menjalankan fungsi lagi, melainkan mengembalikan Promise yang sama.
 * Parameter: fn = fungsi tanpa argumen yang mengembalikan Promise<T> (mis. permintaan ke server).
 *   `<T>` = generic: tipe hasilnya mengikuti fn, jadi dipakai ulang untuk jenis data apa pun.
 * Nilai kembali: fungsi baru bertipe sama (() => Promise<T>).
 * Langkah: (1) variabel `inflight` di dalam closure menyimpan Promise yang sedang jalan (null = idle);
 *   (2) panggilan baru bila idle: jalankan fn(), simpan Promise-nya, dan pasang `.finally` yang mengosongkan
 *   `inflight` ketika selesai (sukses maupun gagal); (3) panggilan baru saat sedang jalan: kembalikan Promise yang sama.
 * Closure = fungsi yang "mengingat" variabel di luar dirinya; di sini `inflight` hidup selama fungsi hasil kembalian
 *   dipakai (padanan terdekat di PHP: closure `use (&$inflight)`).
 * Kasus tepi: bila fn gagal, Promise yang sama ditolak untuk semua pemanggil yang menunggu, lalu `inflight` dikosongkan
 *   sehingga panggilan berikutnya mencoba lagi. Tidak ada cache hasil: begitu selesai, panggilan baru menjalankan fn lagi.
 * Efek samping: hanya mengubah variabel closure.
 * Dipakai: InAppNotificationsBell.tsx, `const fetchNotificationsShared = shareInflight(() => ... getInAppNotifications(20))`.
 * Kalau diubah: bila `.finally` dihapus, `inflight` tidak pernah dikosongkan dan lonceng terus menampilkan data lama
 *   (permintaan tidak pernah diulang).
 */
/**
 * Satu permintaan yang sedang berjalan dipakai bersama pemanggil lain. AppShell memasang lonceng di sidebar desktop
 * dan di header mobile sekaligus (salah satunya disembunyikan CSS), jadi tanpa ini setiap siklus polling dua kali
 * ke `/api/notifications/in-app`.
 */
export function shareInflight<T>(fn: () => Promise<T>): () => Promise<T> {
  let inflight: Promise<T> | null = null; // pekerjaan yang sedang berjalan, null bila tidak ada
  return () => { // fungsi pembungkus yang dipanggil pemakai
    if (!inflight) { // tidak ada pekerjaan berjalan:
      inflight = fn().finally(() => { // mulai pekerjaan dan catat janjinya
        inflight = null; // selesai (berhasil atau gagal): kosongkan catatan
      });
    }
    return inflight; // kembalikan janji yang sedang berjalan agar panggilan bersamaan berbagi hasil
  };
}

/*
 * formatUnreadBadge
 * Tujuan: mengubah jumlah belum dibaca menjadi teks kecil di lencana lonceng.
 * Parameter: unreadCount = angka dari server. Nilai kembali: string (mis. "7", "99+") atau null (lencana disembunyikan).
 * Langkah: (1) bukan angka hingga (NaN atau Infinity) atau nol/negatif -> null; (2) Math.floor membulatkan ke bawah
 *   (pecahan dibuang); (3) lebih dari 99 -> "99+", selain itu angkanya sebagai string.
 * Efek samping: tidak ada. Dipakai InAppNotificationsBell.
 * Kalau diubah: mengganti 99 mengubah batas "99+" (tes: tests/inAppNotifications.test.ts).
 */
/** Label jumlah belum dibaca untuk lencana lonceng: null bila 0, `99+` bila lebih dari 99. */
export function formatUnreadBadge(unreadCount: number): string | null {
  if (!Number.isFinite(unreadCount) || unreadCount <= 0) return null; // bukan angka terhingga atau nol: tanpa lencana
  const n = Math.floor(unreadCount); // buang pecahan
  return n > 99 ? "99+" : String(n); // lebih dari 99 ditulis 99+
}

/*
 * safeNotificationHref
 * Tujuan: mencegah tautan notifikasi membawa pengguna ke situs luar (open redirect) atau memicu skema berbahaya.
 * Parameter: href = nilai apa pun (tipe `unknown`, tidak dipercaya). Nilai kembali: string rute internal, atau null.
 * Langkah: (1) bukan string -> null; (2) trim spasi; (3) harus diawali "/" dan TIDAK diawali "//" (garis miring ganda
 *   berarti "protocol-relative URL" yang menunjuk ke situs lain, mis. //situs-lain.com); (4) kembalikan hasil trim.
 * Contoh: "/approvals" lolos; "https://x.com", "javascript:alert(1)", "//x.com", "" ditolak (null).
 * Efek samping: tidak ada. Dipakai InAppNotificationsBell saat notifikasi diklik; null berarti tidak ada tujuan navigasi.
 * Kalau diubah: menghapus pengecekan "//" membuka celah: alamat //situs-lain.com dianggap rute internal.
 */
/** Hanya mengizinkan rute internal aplikasi (dimulai dengan `/` tunggal). */
export function safeNotificationHref(href: unknown): string | null {
  if (typeof href !== "string") return null; // bukan teks: tidak aman
  const trimmed = href.trim(); // buang spasi di tepi
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
  return trimmed; // aman: pakai apa adanya
}

/*
 * applyReadLocally
 * Tujuan: setelah pengguna menandai notifikasi terbaca, perbarui daftar di layar SEGERA (optimistic update) tanpa
 *   menunggu jawaban server, termasuk menghitung ulang angka belum dibaca.
 * Parameter: state = daftar notifikasi sekarang; opts = { ids?: id yang ditandai, all?: tandai semua };
 *   nowIso = waktu baca (bawaan sekarang; dijadikan parameter agar tes bisa memberi nilai tetap).
 * Nilai kembali: objek InAppNotificationsResponse BARU. `state` asli tidak diubah.
 * Langkah: (1) buat Set dari ids (`?? []` = bila ids tidak ada, pakai array kosong); (2) map tiap notifikasi: yang sudah
 *   punya read_at dibiarkan; yang cocok (all, atau id ada di Set) disalin dengan read_at = nowIso (`{ ...item, ... }`
 *   = spread: salin semua field lalu timpa read_at); sisanya dibiarkan; (3) hitung ulang unreadCount dari hasil;
 *   (4) kembalikan state yang disalin dengan items dan unreadCount baru.
 * Efek samping: tidak ada (fungsi murni). Komponen memakainya di `setState((prev) => applyReadLocally(prev, ...))`.
 * Kalau diubah: menghapus baris hitung ulang unreadCount membuat angka lencana tidak turun setelah dibaca.
 */
/** Perbarui state lokal setelah menandai semua atau satu notifikasi terbaca. */
export function applyReadLocally(
  state: InAppNotificationsResponse, // keadaan sekarang
  opts: { ids?: string[]; all?: boolean }, // id yang ditandai dibaca, atau semuanya
  nowIso: string = new Date().toISOString(), // waktu baca (bawaan: sekarang)
): InAppNotificationsResponse { // hasil: keadaan baru
  const idSet = new Set(opts.ids ?? []); // himpunan id yang ditandai
  const items = state.items.map((item) => { // telusuri tiap notifikasi
    if (item.read_at) return item; // sudah dibaca: biarkan
    if (opts.all || idSet.has(item.id)) { // ditandai atau semua ditandai:
      return { ...item, read_at: nowIso }; // salin dengan waktu baca terisi
    }
    return item; // selain itu biarkan
  });
  const unreadCount = items.filter((item) => !item.read_at).length; // hitung ulang yang belum dibaca
  return { ...state, items, unreadCount }; // kembalikan keadaan baru
}

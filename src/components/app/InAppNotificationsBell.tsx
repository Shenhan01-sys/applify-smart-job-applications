/*
 * InAppNotificationsBell.tsx - ikon lonceng notifikasi di sidebar/header, lengkap dengan lencana angka belum dibaca
 * dan laci daftar notifikasi.
 *
 * PERAN
 * Mengambil daftar notifikasi pengguna dari backend, menampilkan jumlah yang belum dibaca di lencana, dan membuka
 * laci (Sheet) berisi daftar saat diklik. Mengklik satu notifikasi menandainya terbaca lalu berpindah ke halaman
 * tujuannya. Ada tombol "Tandai semua dibaca". Data diperbarui tiap 45 detik selama tab terlihat, dan saat laci dibuka.
 *
 * ANALOGI LARAVEL
 * Seperti ikon lonceng di navbar Blade yang memanggil `$user->unreadNotifications` dan `markAsRead()` lewat AJAX.
 * Bedanya, pemanggilan jaringan dilakukan komponen ini (polling tiap 45 detik) ke endpoint backend Fastify
 * `GET /api/notifications/in-app` dan `POST /api/notifications/in-app/read`, bukan dirender server.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipanggil oleh: src/components/app/AppShell.tsx, DUA kali (sidebar desktop dan header ponsel; satu disembunyikan CSS).
 * - Memanggil: automationApi.getInAppNotifications dan automationApi.markInAppNotificationsRead
 *   (src/services/automationApi.ts), helper murni di src/lib/inAppNotifications.ts, router untuk berpindah halaman.
 * - Komponen ini tidak menulis ke database sendiri. Penulisan "sudah dibaca" dilakukan backend (dijaga tes
 *   tests/inAppNotifications.test.ts yang menolak panggilan insert/update/delete ke user_notifications dari browser).
 *
 * DAFTAR ISI FILE
 * - POLL_INTERVAL_MS          : jeda polling 45 detik.
 * - fetchNotificationsShared  : pembungkus yang menyatukan permintaan serentak (dipakai dua lonceng).
 * - InAppNotificationsBell    : komponen utama.
 *   - refresh, handleOpen, handleMarkAllRead, handleItemClick : empat fungsi pendukung di dalamnya.
 *
 * KONSEP REACT YANG MUNCUL DI FILE INI
 * - useState    : state lokal (laci terbuka, sedang memproses, isi notifikasi). Mengubahnya memicu render ulang.
 * - useEffect   : kode yang jalan sesudah tampil dan dibersihkan saat komponen dicopot atau dependensi berubah.
 * - useCallback : menyimpan SATU instance fungsi antar render selama dependensinya sama; perlu karena `refresh`
 *                 dipakai sebagai dependensi useEffect (kalau fungsinya baru tiap render, efek akan jalan terus).
 * - Fragment `<>...</>` : pembungkus tanpa elemen HTML tambahan, untuk mengembalikan dua saudara (tombol dan laci).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa fetchNotificationsShared ditulis di luar komponen?"
 *    Jawab: dua instance lonceng ada di layar sekaligus. Variabel `inflight` di dalam shareInflight harus satu dan
 *    dipakai bersama, jadi pembungkus dibuat sekali di tingkat modul. Bila dibuat di dalam komponen, tiap lonceng
 *    punya salinan sendiri dan permintaan tetap ganda.
 * 2. "Apa yang terjadi saat tab di latar belakang?"
 *    Jawab: interval tetap berdetak, tetapi tiap tik langsung berhenti bila document.visibilityState === "hidden", jadi
 *    tidak ada permintaan jaringan. Saat tab terlihat, tik berikutnya (maksimal 45 detik) memuat ulang, atau langsung
 *    saat laci dibuka.
 * 3. "Kalau server mati, apakah aplikasi error?"
 *    Jawab: tidak. Semua panggilan dibungkus try/catch dan galatnya diabaikan (best-effort); lonceng hanya tidak
 *    berubah.
 * 4. "Kenapa href notifikasi disaring dengan safeNotificationHref?"
 *    Jawab: href berasal dari data server. Fungsi itu hanya meloloskan jalur internal yang diawali satu "/" (menolak
 *    "//host" dan URL luar) sehingga klik notifikasi tidak bisa mengalihkan pengguna ke situs lain.
 */

// Hook bawaan React: useCallback (menyimpan fungsi antar render), useEffect (efek sesudah tampil / pembersihan), useState (state lokal).
import { useCallback, useEffect, useState } from "react";
// useNavigate (TanStack Router) = hook yang mengembalikan fungsi pindah halaman lewat kode; setara `redirect()` di controller Laravel, tetapi jalan di browser.
import { useNavigate } from "@tanstack/react-router";
// lucide-react = pustaka ikon SVG. Bell = ikon lonceng tombol; CheckCheck = ikon centang ganda tombol "Tandai semua dibaca".
import { Bell, CheckCheck } from "lucide-react";
// automationApi = objek di src/services/automationApi.ts yang membungkus semua panggilan HTTP ke backend Fastify (peran mirip kelas Service/HTTP client
// yang memanggil route + controller Laravel). Di sini dipakai dua metodenya: getInAppNotifications dan markInAppNotificationsRead.
import { automationApi } from "@/services/automationApi";
// useAuth = hook buatan proyek (src/contexts/AuthContext.tsx); dipakai hanya untuk tahu apakah ada user yang login (`user?.id`). Analogi `Auth::user()`.
import { useAuth } from "@/contexts/AuthContext";
// isMockMode() = true bila build memakai data contoh (VITE_MOCK_MODE === "true", untuk demo/tes tanpa backend). Di mode ini lonceng tetap memanggil API walau tidak ada user.
import { isMockMode } from "@/lib/appConfig";
// Helper murni dari src/lib/inAppNotifications.ts (tanpa React, bisa dites dengan node --test):
// - shareInflight        : menyatukan beberapa pemanggil serentak menjadi satu permintaan yang sedang berjalan.
// - formatUnreadBadge    : angka belum dibaca -> teks lencana (null bila 0, "99+" bila lebih dari 99).
// - safeNotificationHref : hanya meloloskan jalur internal (diawali satu "/").
// - applyReadLocally     : menghitung state baru setelah sebagian/semua notifikasi ditandai terbaca (tanpa menunggu server).
// - `type InAppNotification`, `type InAppNotificationsResponse` : impor khusus tipe TypeScript, hilang saat dikompilasi.
import {
  applyReadLocally, // fungsi: tandai notifikasi sudah dibaca di salinan lokal (tanpa menunggu server)
  formatUnreadBadge, // fungsi: ubah jumlah belum dibaca menjadi teks lencana (angka, atau 99+ bila lebih dari 99; null bila nol)
  safeNotificationHref, // fungsi: terima alamat tujuan notifikasi hanya bila aman (alamat dalam aplikasi), tolak alamat luar
  shareInflight, // pembungkus: beberapa pemanggil bersamaan memakai satu permintaan yang sedang berjalan
  type InAppNotification, // tipe satu notifikasi
  type InAppNotificationsResponse, // tipe jawaban daftar notifikasi: { items, unreadCount }
// Akhir impor dari lib/inAppNotifications: fungsi pengambil data dan penanda baca.
} from "@/lib/inAppNotifications";
// Sheet = laci yang bergeser dari tepi layar (shadcn/ui di atas Radix Dialog): Esc menutup, fokus terkunci, terbaca sebagai dialog oleh pembaca layar.
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
// Button = komponen tombol bergaya (shadcn/ui, src/components/ui/button.tsx); `variant` dan `size` memilih tampilan.
import { Button } from "@/components/ui/button";

/**
 * Jeda antar pembaruan otomatis daftar notifikasi: 45.000 ms = 45 detik. Pemisah angka `45_000` (underscore) hanya untuk keterbacaan; nilainya 45000.
 * Kalau diubah: angka lebih kecil membuat lencana lebih cepat terbarui tetapi menambah beban request ke backend (dikali jumlah tab dan dua lonceng per tab).
 */
const POLL_INTERVAL_MS = 45_000;

/**
 * Fungsi pengambil daftar notifikasi (20 item terbaru) yang aman dipanggil serentak.
 *
 * shareInflight(fn) mengembalikan fungsi baru: kalau ada permintaan yang masih berjalan, pemanggil berikutnya mendapat Promise yang sama;
 * setelah selesai (`.finally`) penanda dikosongkan sehingga panggilan berikutnya membuat permintaan baru. Jadi dua lonceng yang memanggil
 * berbarengan hanya menghasilkan SATU request ke GET /api/notifications/in-app?limit=20.
 * Dibuat di tingkat modul (bukan di dalam komponen) supaya penanda `inflight` dipakai bersama oleh semua instance.
 */
// Lonceng terpasang dua kali di AppShell (sidebar desktop dan header mobile): satu permintaan dipakai bersama.
const fetchNotificationsShared = shareInflight(() => automationApi.getInAppNotifications(20));

/**
 * Komponen lonceng notifikasi (tidak menerima props).
 *
 * @returns Fragment berisi dua hal: tombol lonceng (dengan lencana angka) dan Sheet laci daftar notifikasi.
 *
 * State:
 * - open    : laci terbuka atau tidak.
 * - loading : sedang memproses "Tandai semua dibaca" (mematikan tombol agar tidak diklik dua kali).
 * - state   : {items, unreadCount} terakhir dari server, bisa diubah lokal oleh applyReadLocally.
 *
 * Langkah kerja:
 * 1. useEffect pertama kali (dan saat user berganti): muat daftar lewat refresh(), lalu atur interval 45 detik.
 * 2. Tiap tik interval: lewati bila tab tersembunyi; selain itu refresh().
 * 3. Klik lonceng -> handleOpen(true) -> buka laci + refresh() agar data terbaru.
 * 4. Klik satu notifikasi -> handleItemClick: tandai terbaca (optimistik), tutup laci, pindah ke href yang aman.
 * 5. Klik "Tandai semua dibaca" -> handleMarkAllRead: POST ke server dulu, baru state lokal diperbarui.
 *
 * Kasus tepi: tanpa user login dan bukan mode mock -> state dikosongkan dan tidak ada request. Galat jaringan diabaikan diam-diam.
 * Efek samping: request HTTP ke backend (GET dan POST), setInterval (dibersihkan saat unmount), navigasi router.
 * Kalau diubah: menghapus pemeriksaan `visibilityState` membuat tab latar tetap menembak request tiap 45 detik;
 * menghapus `return () => clearInterval(timer)` membuat interval menumpuk tiap user berganti atau lonceng dicopot (kebocoran).
 */
export function InAppNotificationsBell() {
  // Hanya `user` yang dipakai (destructuring): dipakai untuk memutuskan boleh memuat notifikasi atau tidak.
  const { user } = useAuth();
  const navigate = useNavigate(); // fungsi pindah halaman TanStack Router
  const [open, setOpen] = useState(false); // true bila laci notifikasi terbuka
  const [loading, setLoading] = useState(false); // true selama menandai semua dibaca
  // useState<InAppNotificationsResponse>(...): tanda `<...>` = generics TypeScript, menetapkan tipe isi state supaya setState hanya menerima bentuk
  // {items, unreadCount}. Nilai awal: daftar kosong dan 0 belum dibaca.
  const [state, setState] = useState<InAppNotificationsResponse>({ items: [], unreadCount: 0 });

  /**
   * Memuat ulang daftar notifikasi dari server dan menyimpannya di state.
   *
   * Langkah: (1) bila tidak ada user dan bukan mode mock -> berhenti; (2) await fetchNotificationsShared() (satu request bersama); (3) setState(hasil).
   * Galat: ditangkap `catch` kosong dan diabaikan (best-effort) supaya lonceng tidak pernah mengganggu navigasi.
   * `useCallback(fn, [user?.id])` = identitas fungsi hanya berubah bila id user berubah; ini penting karena `refresh` ada di daftar dependensi useEffect di bawah.
   * Kalau diubah: menghapus `[user?.id]` dari dependensi membuat refresh memakai id user lama setelah ganti akun.
   */
  const refresh = useCallback(async () => {
    if (!user?.id && !isMockMode()) return; // tanpa pengguna login (dan bukan mode contoh): tidak memanggil backend
    try { // try/catch karena memanggil jaringan
      const res = await fetchNotificationsShared(); // GET daftar 20 notifikasi terbaru lewat backend; backend yang membaca database, browser tidak menulis ke tabel notifikasi
      setState(res); // simpan jawaban { items, unreadCount } ke state
    } catch { // galat jaringan diabaikan: lonceng tetap menampilkan data terakhir, tanpa pesan galat
      // Best-effort: lonceng tidak boleh mengganggu navigasi bila server sedang tidak terjangkau.
    }
  }, [user?.id]); // dibuat ulang hanya bila akun berganti

  // Efek polling. Dependensi [user?.id, refresh] = jalan ulang bila user berganti. Urutan: (a) tanpa user -> kosongkan state; (b) muat sekali sekarang
  // (`void refresh()`: `void` menandai Promise sengaja tidak ditunggu); (c) pasang setInterval; (d) return fungsi pembersih yang menghentikan interval.
  useEffect(() => {
    if (!user?.id && !isMockMode()) { // pengguna keluar: kosongkan daftar dan hentikan
      setState({ items: [], unreadCount: 0 }); // kosongkan notifikasi supaya akun lama tidak terlihat
      return; // berhenti: tidak memasang polling
    }
    void refresh(); // muat sekali saat lonceng tampil
    const timer = setInterval(() => { // polling tiap POLL_INTERVAL_MS (45 detik) supaya lencana ikut terbaru tanpa muat ulang halaman
      // Tab di latar belakang tidak perlu polling; refresh berjalan lagi saat tab terlihat dan lonceng dibuka.
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void refresh(); // tab sedang terlihat: muat ulang
    }, POLL_INTERVAL_MS); // interval antar muat ulang
    return () => clearInterval(timer); // cleanup: hentikan timer saat komponen dilepas atau akun berganti
  }, [user?.id, refresh]); // efek jalan ulang bila akun berganti

  // Dipanggil Sheet lewat onOpenChange (true saat dibuka, false saat ditutup via Esc/klik luar) dan oleh tombol lonceng. Memuat ulang hanya saat membuka.
  const handleOpen = (next: boolean) => {
    setOpen(next); // buka atau tutup laci
    if (next) void refresh(); // saat laci dibuka, muat ulang agar isinya terbaru
  };

  /**
   * Menandai semua notifikasi terbaca.
   *
   * Berbeda dari handleItemClick, jalur ini NON-optimistik: menunggu POST ke server (`markInAppNotificationsRead({ all: true })`) berhasil dulu, baru
   * memperbarui state lokal dengan applyReadLocally. Bila gagal, galat diabaikan dan daftar tetap seperti semula. `finally` selalu mematikan penanda loading.
   * Kalau diubah: memindahkan setState ke sebelum await membuat lencana langsung nol walau server gagal (tampil terbaca padahal belum).
   */
  const handleMarkAllRead = async () => {
    setLoading(true); // kunci tombol selama proses
    try { // try/catch/finally karena memanggil jaringan
      await automationApi.markInAppNotificationsRead({ all: true }); // POST tandai semua notifikasi pengguna sebagai dibaca (all: true); backend memperbarui kolom read_at
      setState((prev) => applyReadLocally(prev, { all: true })); // setelah server berhasil, perbarui salinan lokal: semua notifikasi dianggap dibaca dan lencana hilang
    } catch { // galat diabaikan diam-diam: daftar tetap terlihat dan status di layar belum berubah
      // Abaikan diam-diam; user tetap dapat melihat daftar.
    } finally {
      setLoading(false); // buka kunci tombol
    }
  };

  /**
   * Menangani klik satu notifikasi.
   *
   * @param item notifikasi yang diklik.
   * Langkah: (1) bila belum dibaca (`read_at` kosong) -> tandai terbaca di state LOKAL dulu (optimistik, UI langsung berubah) lalu kirim POST ke server di latar
   * (`.catch(() => {})` menelan galat; bila gagal, polling berikutnya akan mengembalikan statusnya dari server); (2) saring href dengan safeNotificationHref;
   * (3) tutup laci; (4) bila href aman, navigate ke sana.
   * `navigate({ to: target as any })`: `as any` = mematikan pengecekan tipe untuk argumen ini, karena `target` string dinamis dari server, bukan salah satu rute
   * yang dikenal kompilator; keamanannya dijaga safeNotificationHref (hanya jalur internal).
   */
  const handleItemClick = async (item: InAppNotification) => {
    if (!item.read_at) { // hanya notifikasi belum dibaca yang perlu ditandai
      setState((prev) => applyReadLocally(prev, { ids: [item.id] })); // optimistic update: tandai satu notifikasi sebagai dibaca di layar
      void automationApi.markInAppNotificationsRead({ ids: [item.id] }).catch(() => {}); // kirim tandai-dibaca ke backend tanpa menunggu; galat diabaikan (void membuang janji, catch kosong menelan galat)
    }
    const target = safeNotificationHref(item.href); // alamat tujuan hanya dipakai bila lolos pemeriksaan keamanan (cegah pengalihan ke situs luar)
    setOpen(false); // tutup laci
    if (target) { // bila ada tujuan yang aman
      navigate({ to: target as any }); // pindah ke halaman tujuan; as any karena nama rute berupa teks dinamis yang tidak dikenal TypeScript
    }
  };

  // Teks lencana: null bila tidak ada yang belum dibaca (lencana tidak digambar), "99+" bila > 99, selain itu angkanya.
  const badge = formatUnreadBadge(state.unreadCount);

  // Peta JSX. `<>...</>` (Fragment) mengembalikan dua saudara tanpa elemen pembungkus:
  // 1. <button> lonceng: `aria-label` memuat jumlah belum dibaca agar terbaca pembaca layar; `badge && <span>` menggambar lencana hanya bila ada angka.
  // 2. <Sheet open={open} onOpenChange={handleOpen}> laci dari kanan, berisi:
  //    a. header judul + deskripsi;
  //    b. baris "N belum dibaca" / "Semua sudah dibaca" + tombol "Tandai semua dibaca" (hanya bila unreadCount > 0);
  //    c. daftar: bila kosong tampil kotak "Belum ada notifikasi baru", bila ada `state.items.map(...)` menggambar satu <button> per notifikasi
  //       (key = item.id), gaya berbeda untuk yang sudah/belum dibaca, titik biru bagi yang belum dibaca, `whitespace-pre-line` agar baris baru di isi pesan terlihat.
  // Ekspresi `kondisi ? A : B` memilih satu dari dua tampilan (seperti `@if/@else`). `data-testid` hanya penanda untuk tes otomatis.
  return (
    // Fragmen pembungkus: tombol lonceng dan laci dikembalikan tanpa div tambahan.
    <>
      {/* Tombol lonceng: membuka laci notifikasi. aria-label memuat jumlah belum dibaca untuk pembaca layar. */}
      <button
        // type=button: tombol ini bukan pengirim formulir.
        type="button"
        // onClick: membuka laci notifikasi.
        onClick={() => handleOpen(true)}
        // data-testid: penanda untuk tes otomatis.
        data-testid="in-app-notifications-bell"
        // aria-label: nama tombol yang memuat jumlah belum dibaca untuk pembaca layar.
        aria-label={badge ? `Notifikasi (${badge} belum dibaca)` : "Notifikasi"}
        // aria-haspopup=dialog: memberi tahu pembaca layar bahwa tombol membuka dialog.
        aria-haspopup="dialog"
        // aria-expanded: keadaan terbuka atau tertutup laci.
        aria-expanded={open}
        // className: tombol lingkaran 44 px dengan gaya Tailwind (area sentuh minimal).
        className="relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-black/[8%] bg-white/80 text-foreground hover:bg-black/[4%] transition"
      >
        {/* Ikon lonceng. */}
        <Bell className="h-4 w-4" aria-hidden="true" />
        {/* Lencana angka hanya tampil bila ada notifikasi belum dibaca. */}
        {badge && (
          // Lencana angka di pojok kanan atas tombol.
          <span
            // data-testid: penanda lencana untuk tes otomatis.
            data-testid="in-app-notifications-badge"
            // className: lencana kecil di pojok kanan atas tombol.
            className="absolute -right-1 -top-1 inline-flex min-w-5 h-5 items-center justify-center rounded-full bg-primary px-1 text-xs font-bold leading-none text-white"
          >
            {/* Teks lencana (mis. 3 atau 9+). */}
            {badge}
          </span>
        )}
      </button>

      {/* Laci notifikasi dari kanan (Sheet shadcn/ui, berbasis Radix Dialog: fokus terkunci, Esc menutup). */}
      <Sheet open={open} onOpenChange={handleOpen}>
        {/* Isi laci dengan kolom yang bisa digulir. */}
        <SheetContent side="right" className="w-80 sm:w-96 max-w-[92%] overflow-y-auto bg-[#F4F1E8] p-5">
          {/* Kepala laci: judul dan keterangan. */}
          <SheetHeader className="pr-8 text-left">
            {/* Judul laci. */}
            <SheetTitle className="font-display font-extrabold">Notifikasi</SheetTitle>
            {/* Keterangan laci untuk pembaca layar. */}
            <SheetDescription>Pembaruan status lamaran dan pengingat tindak lanjut.</SheetDescription>
          </SheetHeader>

          {/* Baris ringkasan jumlah belum dibaca dan tombol Tandai semua. */}
          <div className="mt-4 flex items-center justify-between">
            {/* Teks ringkasan. */}
            <span className="text-xs text-muted-foreground">
              {/* Teks sesuai jumlah belum dibaca: ada atau semua sudah dibaca. */}
              {state.unreadCount > 0 ? `${state.unreadCount} belum dibaca` : "Semua sudah dibaca"}
            </span>
            {/* Tombol tandai semua hanya tampil bila ada yang belum dibaca. */}
            {state.unreadCount > 0 && (
              // Tombol tandai semua; nonaktif saat data sedang dimuat.
              <Button
                // type=button: bukan pengirim formulir.
                type="button"
                // variant=ghost: gaya tombol transparan.
                variant="ghost"
                // size=sm: ukuran tombol kecil.
                size="sm"
                // disabled: nonaktif selama data sedang dimuat.
                disabled={loading}
                // onClick: menandai semua notifikasi sebagai sudah dibaca.
                onClick={handleMarkAllRead}
                // data-testid: penanda tombol untuk tes otomatis.
                data-testid="in-app-notifications-mark-all"
                // className: tinggi 44 px dan jarak antara ikon dan teks.
                className="min-h-11 gap-1.5 text-xs"
              >
                {/* Ikon centang ganda. */}
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                {/* Teks tombol. */}
                Tandai semua dibaca
              </Button>
            )}
          </div>

          {/* Daftar notifikasi. */}
          <div className="mt-3 space-y-2" data-testid="in-app-notifications-list">
            {/* Cabang if/else: kosong atau berisi. */}
            {state.items.length === 0 ? (
              // Kotak kosong: tampil bila belum ada notifikasi.
              <div className="rounded-xl border border-black/[8%] bg-white/70 p-4 text-sm text-muted-foreground">
                {/* Pesan saat belum ada notifikasi. */}
                Belum ada notifikasi baru. Pembaruan status lamaran akan muncul di sini.
              </div>
            // Cabang else: daftar notifikasi bila isinya ada.
            ) : (
              // Satu tombol per notifikasi (map = perulangan); klik menandai dibaca dan membuka tujuan bila ada.
              state.items.map((item) => (
                // Satu tombol per notifikasi; klik menandai dibaca dan membuka tujuan.
                <button
                  // key: id unik notifikasi agar React mengenali item saat daftar berubah.
                  key={item.id}
                  // type=button: bukan pengirim formulir.
                  type="button"
                  // onClick: menjalankan penanganan klik untuk notifikasi ini.
                  onClick={() => void handleItemClick(item)}
                  // className: gaya dasar tombol; warna ditentukan oleh kondisi di bawah.
                  className={`w-full min-h-11 rounded-xl border p-3 text-left transition ${
                    // Kondisi: sudah dibaca bila read_at terisi.
                    item.read_at
                      // Gaya untuk notifikasi yang sudah dibaca (redup).
                      ? "border-black/[6%] bg-white/60 text-muted-foreground hover:bg-white"
                      // Gaya untuk notifikasi yang belum dibaca (lebih tegas, ada bayangan).
                      : "border-primary/30 bg-white text-foreground shadow-xs hover:bg-primary/5"
                  // Penutup ekspresi kelas dinamis.
                  }`}
                >
                  {/* Baris judul notifikasi dan titik penanda belum dibaca. */}
                  <div className="flex items-start justify-between gap-2">
                    {/* Judul notifikasi. */}
                    <p className="text-sm font-semibold leading-snug">{item.title}</p>
                    {/* Titik biru kecil hanya untuk notifikasi belum dibaca. */}
                    {!item.read_at && (
                      // Titik penanda biru untuk notifikasi yang belum dibaca.
                      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Belum dibaca" />
                    )}
                  </div>
                  {/* Isi notifikasi; whitespace-pre-line menjaga baris baru dari isi pesan. */}
                  <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-muted-foreground">{item.body}</p>
                </button>
              ))
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

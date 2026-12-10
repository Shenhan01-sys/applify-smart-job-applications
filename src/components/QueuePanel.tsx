/*
 * QueuePanel.tsx - panel "Antrean Agen" di halaman Lamaran: daftar 10 tugas agen terbaru milik pengguna beserta statusnya.
 *
 * PERAN
 * Membaca tabel `automation_queue` (tugas yang menunggu atau sudah dijalankan worker/ekstensi) dan menampilkan tiap tugas sebagai
 * kartu: jenis tugas, judul lowongan, lencana status berwarna, waktu relatif, dan petunjuk. Selama masih ada tugas pending atau
 * processing, daftar dimuat ulang tiap 15 detik. Panel menyembunyikan diri bila belum ada tugas sama sekali.
 *
 * ANALOGI LARAVEL
 * Seperti widget dashboard yang menampilkan `Job::where('user_id', auth()->id())->latest()->limit(10)->get()` (antrean queue
 * Laravel) dan di-refresh lewat polling AJAX, dengan label status yang dibedakan warna.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipanggil oleh: src/routes/applications.tsx (`<QueuePanel onApplyFinished=... fieldsFilledByQueue=... sentByQueue=... />`).
 * - Memanggil: automationQueue.getQueue(10) (src/services/automationQueue.ts), yang membaca Supabase langsung (browser -> Supabase,
 *   bukan lewat backend Fastify); fungsi pelabelan di src/lib/statusLabels.ts; relativeTime di src/lib/dashboardStats.ts.
 * - Panel ini hanya MEMBACA antrean. Tugas dibuat saat pengguna menyetujui lamaran di /approvals, dikerjakan worker atau ekstensi.
 *
 * DAFTAR ISI FILE
 * - POLL_MS     : jeda muat ulang 15 detik.
 * - TONE        : peta status tampilan -> kelas warna lencana.
 * - StatusIcon  : ikon kecil sesuai status.
 * - QueuePanel  : komponen utama (export bernama).
 *   - load      : fungsi pemuat (useCallback).
 *
 * KONSEP REACT YANG MUNCUL DI FILE INI
 * - useState    : state lokal (items, error, refreshing); mengubahnya memicu render ulang.
 * - useRef      : kotak {current} yang bertahan antar render dan tidak memicu render ulang. Dipakai untuk `seen` dan `finishedRef`.
 * - useCallback : menyimpan satu instance fungsi antar render selama dependensinya tidak berubah.
 * - useEffect   : kode sesudah tampil; fungsi yang di-return = pembersih (cleanup) saat komponen dicopot atau dependensi berubah.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa polling hanya jalan bila ada tugas aktif?"
 *    Jawab: `hasActive` dihitung dari items. Efek kedua hanya memasang timer bila hasActive true; begitu semua tugas selesai,
 *    hasActive false, efek dijalankan ulang, tidak ada timer baru, dan timer lama dibersihkan oleh cleanup.
 * 2. "Untuk apa `finishedRef` dan `seen`?"
 *    Jawab: `seen` menyimpan status tiap tugas pada pemuatan sebelumnya. Saat ada tugas apply yang tadinya pending/processing dan kini
 *    selesai atau gagal, load memanggil onApplyFinished supaya halaman Lamaran memuat ulang datanya. `finishedRef` menyimpan callback
 *    terbaru tanpa membuat `load` berubah identitas (kalau onApplyFinished masuk ke dependensi useCallback, timer akan dibuat ulang tiap induk render).
 * 3. "Kenapa status 'completed' tidak selalu hijau?"
 *    Jawab: untuk tugas apply, completed hanya berarti agen selesai bekerja, belum tentu lamaran terkirim. Bila tidak ada log terkirim
 *    (sentByQueue) maka lencana kuning "(belum terkirim)", dan bila tanpa isian terisi, kuning "perlu isi sendiri". Hijau hanya untuk yang sungguh selesai.
 * 4. "Dari mana data antrean dibaca, lewat backend atau langsung?"
 *    Jawab: langsung dari browser ke Supabase dengan sesi pengguna (query `.eq("user_id", user.id)` di automationQueue.getQueue). Filter di browser
 *    hanya merapikan hasil; pemisahan data antar pengguna yang sebenarnya seharusnya dijaga aturan RLS di database (aturannya tidak terlihat
 *    di file ini; periksa berkas migrasi di folder supabase/).
 */

// Hook bawaan React: useCallback (cache fungsi), useEffect (efek), useRef (kotak nilai), useState (state).
import { useCallback, useEffect, useRef, useState } from "react";
// lucide-react = pustaka ikon SVG; tiap nama adalah komponen. RefreshCw = ikon tombol "Muat ulang"; ikon status lain dipakai oleh StatusIcon.
import { AlertCircle, Bot, CheckCircle2, Clock, Loader2, XCircle, RefreshCw } from "lucide-react";
// automationQueue = objek layanan (src/services/automationQueue.ts), mirip kelas Repository: `getQueue(limit)` membaca tabel automation_queue lewat Supabase.
// `type QueueItem` = tipe TypeScript untuk satu baris antrean (hilang saat dikompilasi).
import { automationQueue, type QueueItem } from "@/services/automationQueue";
// Mengubah objek galat apa pun (jaringan, Supabase) menjadi kalimat berbahasa Indonesia untuk pengguna; argumen kedua = kalimat cadangan.
import { describeError } from "@/lib/authErrors";
// Fungsi pelabelan di src/lib/statusLabels.ts (semuanya murni dan dites):
// - applyJobFinished   : true bila ada tugas apply yang tadi masih berjalan dan kini selesai/gagal.
// - isEmailTestMode    : tugas email yang selesai tetapi tidak benar-benar dikirim (mode uji).
// - isQueueActive      : status pending atau processing.
// - isQueueNeedsManual : tugas apply selesai tetapi tidak ada isian terisi (perlu diisi sendiri).
// - queueDisplayLabel / queueStatusHint / queueTypeLabel : label status, petunjuk, dan nama jenis tugas.
import { applyJobFinished, isEmailTestMode, isQueueActive, isQueueNeedsManual, queueDisplayLabel, queueStatusHint, queueTypeLabel } from "@/lib/statusLabels";
// Mengubah tanggal ISO menjadi teks relatif ("baru saja", "5 mnt lalu", "2 hari lalu").
import { relativeTime } from "@/lib/dashboardStats";

/**
 * Jeda muat ulang otomatis: 15.000 ms = 15 detik (`15_000` = pemisah angka agar terbaca). Hanya dipakai saat ada tugas aktif.
 * Kalau diubah: angka kecil = status lebih cepat berubah tetapi lebih banyak query ke Supabase; angka besar = lebih hemat tetapi lambat terlihat.
 */
const POLL_MS = 15_000;

/**
 * Peta status tampilan -> kelas Tailwind warna lencana. `Record<string, string>` = objek dengan kunci string bebas.
 * Kunci "pending/processing/completed/failed" berasal dari kolom status antrean; "needs_manual" dan "filled_only" adalah status TAMPILAN buatan komponen ini
 * (bukan nilai di database): needs_manual = selesai tanpa isian/mode uji, filled_only = terisi tetapi belum terkirim.
 * Kalau diubah: mengganti warna "completed" ke hijau untuk tugas apply akan menyesatkan pengguna (terlihat seperti sudah terkirim).
 */
const TONE: Record<string, string> = {
  pending: "bg-amber-100 text-amber-900 border-amber-300", // menunggu giliran dibawa worker: kuning (amber)
  processing: "bg-blue-100 text-blue-900 border-blue-300", // sedang dikerjakan worker: biru
  completed: "bg-green-100 text-green-900 border-green-300", // selesai tanpa masalah: hijau; hijau hanya milik tugas yang sungguh selesai
  filled_only: "bg-amber-100 text-amber-900 border-amber-300", // isian sudah terisi tetapi belum dikirim: kuning, supaya tidak dikira terkirim
  failed: "bg-red-100 text-red-900 border-red-300", // gagal: merah
  // Tugas apply yang selesai tanpa mengisi apa pun (isQueueNeedsManual): bukan sukses, bukan galat. Kuning, sama
  // dengan lencana "Isi sendiri di situs" pada kartu lamaran.
  needs_manual: "bg-amber-100 text-amber-900 border-amber-300",
};

/**
 * Ikon status. @param status status tampilan (kunci TONE). Urutan if: needs_manual/filled_only -> tanda seru; processing -> spinner;
 * completed -> centang; failed -> silang; lainnya (pending) -> jam. `aria-hidden` menyembunyikan ikon dari pembaca layar karena teks status ada di sebelahnya.
 */
function StatusIcon({ status }: { status: string }) {
  if (status === "needs_manual" || status === "filled_only") return <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />; // tugas perlu tindakan manual atau baru terisi: ikon peringatan
  if (status === "processing") return <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />; // sedang diproses: spinner berputar (animate-spin)
  if (status === "completed") return <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />; // selesai: ikon centang
  if (status === "failed") return <XCircle className="h-3.5 w-3.5" aria-hidden="true" />; // gagal: ikon silang
  return <Clock className="h-3.5 w-3.5" aria-hidden="true" />; // keadaan lain (pending): ikon jam
}

/**
 * Panel antrean agen (komponen utama; penjelasan konteks ada di JSDoc di atasnya).
 *
 * @param onApplyFinished     opsional; dipanggil sekali saat sebuah tugas apply berpindah dari berjalan ke selesai/gagal.
 * @param fieldsFilledByQueue opsional; peta id tugas -> jumlah isian yang terisi (dari log), null bila tidak diketahui.
 * @param sentByQueue         opsional; peta id tugas -> true bila log menunjukkan lamaran sudah terkirim.
 * @returns <section> daftar tugas, atau null saat pemuatan pertama / daftar kosong tanpa galat.
 *
 * Langkah kerja:
 * 1. Efek pertama: `load()` sekali saat komponen terpasang.
 * 2. `load`: set refreshing; ambil 10 tugas; bandingkan dengan status sebelumnya (`seen`) untuk mendeteksi tugas apply yang baru selesai; simpan items; bila ada yang baru selesai, panggil onApplyFinished.
 * 3. Efek kedua: bila ada tugas aktif, jadwalkan load tiap POLL_MS; bersihkan saat tidak ada tugas aktif atau komponen dicopot.
 * 4. Render: untuk tiap tugas hitung status tampilan (`shown`) lalu gambar kartunya.
 *
 * Kasus tepi: gagal memuat -> pesan galat + tombol "Coba lagi", daftar lama tetap bila ada; items null dan tidak ada galat -> null (tidak berkedip kosong).
 * Efek samping: query Supabase (hanya baca), timer polling, pemanggilan callback induk. Tidak menulis data.
 * Kalau diubah: menghapus `finishedRef` dan memanggil `onApplyFinished` langsung dari useCallback membuat `load` dibuat ulang saat induk render;
 * menghapus pengecekan `items.length === 0` membuat panel kosong selalu tampil di halaman Lamaran.
 */
/**
 * Antrean tugas agen milik pengguna (tabel automation_queue). Tombol "Isi Formulir Saja" di jendela AI Apply
 * menjanjikan "Pantau di Applications"; panel ini yang memenuhi janji itu. Dimuat ulang tiap 15 detik selama
 * ada tugas yang belum selesai. Ditaruh di bawah papan lamaran dengan margin atas (`mt-6`): panel muncul belakangan
 * dan tingginya berubah-ubah, jadi di atas papan ia menggeser papan (temuan 31).
 *
 * Worker mengubah lamaran dan menulis log percobaan saat tugas apply selesai, padahal halaman Lamaran hanya
 * memuat datanya sekali. Karena itu panel memanggil `onApplyFinished` saat sebuah tugas apply berpindah dari
 * berjalan ke selesai atau gagal (tanpa polling tambahan: pemuatan berkala panel ini sudah ada).
 * `fieldsFilledByQueue` (id tugas -> isian yang terisi, dari log percobaan) membuat petunjuk tugas apply yang
 * selesai tanpa mengisi apa pun berbeda dari yang berhasil mengisi.
 */
export function QueuePanel({
  onApplyFinished, // callback opsional dari induk (halaman Lamaran) yang dipanggil saat tugas apply selesai
  fieldsFilledByQueue, // peta id tugas ke jumlah isian terisi, dari log percobaan
  sentByQueue, // peta id tugas ke true bila log menunjukkan lamaran sudah terkirim
// Penutup destruktur parameter; lanjut ke tipe props.
}: {
  onApplyFinished?: () => void; // tanda ? = prop boleh tidak diberikan; () => void = fungsi tanpa argumen dan tanpa nilai kembali
  fieldsFilledByQueue?: Record<string, number | null>; // Record<string, number | null> = objek dengan kunci string; nilai null berarti jumlah tidak diketahui
  /** Id tugas yang menurut log percobaan sudah terkirim: tidak pernah berlabel "belum terkirim". */
  sentByQueue?: Record<string, true>;
// Penutup tipe props dan awal isi fungsi.
}) {
  // useState<QueueItem[] | null>: `null` = belum selesai dimuat pertama kali (beda dari `[]` = sudah dimuat dan memang kosong); `<...>` = generics TypeScript.
  const [items, setItems] = useState<QueueItem[] | null>(null);
  const [error, setError] = useState(""); // pesan galat pemuatan; string kosong berarti tidak ada galat
  const [refreshing, setRefreshing] = useState(false); // true selama sedang memuat ulang; dipakai mematikan tombol dan memutar ikon
  // useRef(new Map()) = peta id tugas -> status pemuatan sebelumnya. Disimpan di ref (bukan state) karena mengubahnya tidak boleh memicu render ulang.
  // Status tiap tugas pada pemuatan sebelumnya, untuk mendeteksi tugas apply yang baru saja selesai.
  const seen = useRef(new Map<string, string>());
  // Pola "ref terbaru": baris berikutnya menyalin prop onApplyFinished ke ref pada SETIAP render, sehingga `load` (yang dibuat sekali) selalu memanggil versi terbaru callback induk
  // tanpa perlu menaruh callback itu di dependensi useCallback.
  const finishedRef = useRef(onApplyFinished);
  finishedRef.current = onApplyFinished; // tiap render, ref diisi callback terbaru dari induk; mengubah ref tidak memicu render ulang

  /**
   * Memuat antrean dari server dan memperbarui state.
   *
   * Langkah: (1) setRefreshing(true); (2) `await automationQueue.getQueue(10)` = SELECT id, job_type, status, error_message, created_at, completed_at, payload FROM automation_queue
   * WHERE user_id = <pengguna> ORDER BY created_at DESC LIMIT 10 (lalu judul lowongan dari tabel jobs); (3) `applyJobFinished(seen.current, next)` = apakah ada tugas apply yang baru selesai;
   * (4) perbarui `seen` dengan status terbaru (`new Map(next.map(i => [i.id, i.status]))` = membangun peta dari array pasangan); (5) setItems, hapus galat; (6) bila ada yang baru selesai,
   * `finishedRef.current?.()` (`?.()` = panggil hanya bila fungsi ada).
   * Galat: ditangkap, pesan manusiawi lewat describeError; `finally` selalu mematikan penanda refreshing.
   * Dependensi `[]`: fungsi dibuat sekali dan tidak pernah berubah identitas, jadi efek yang memakainya tidak berjalan ulang karenanya.
   */
  const load = useCallback(async () => {
    setRefreshing(true); // tombol Muat ulang dikunci dan ikon berputar
    try { // try/catch/finally: getQueue memanggil jaringan dan bisa melempar galat
      const next = await automationQueue.getQueue(10); // query ke Supabase lewat service; RLS membatasi hanya baris milik pengguna yang masuk; 10 tugas terbaru
      const finished = applyJobFinished(seen.current, next); // bandingkan status tiap tugas sekarang dengan pemuatan sebelumnya; hasilnya true bila ada tugas apply yang baru selesai
      seen.current = new Map(next.map((i) => [i.id, i.status])); // simpan status terbaru untuk perbandingan pemuatan berikutnya (ref, tidak memicu render)
      setItems(next); // perbarui daftar di layar
      setError(""); // hapus galat lama karena kali ini berhasil
      if (finished) finishedRef.current?.(); // beri tahu halaman induk supaya memuat ulang data lamaran dan log; ?.() = panggil hanya bila callback ada
    } catch (err) { // galat jaringan atau server
      setError(describeError(err, "Antrean agen belum bisa dimuat.")); // pesan Indonesia dari describeError; daftar lama tetap ditampilkan karena items tidak diubah
    } finally { // finally jalan pada sukses maupun galat
      setRefreshing(false); // buka kunci tombol dan hentikan ikon berputar
    }
  // Dependensi efek []: efek dijalankan ulang bila nilainya berubah.
  }, []);

  // Efek pemuatan pertama: jalan sekali saat terpasang (karena `load` stabil, [load] tidak berubah).
  useEffect(() => {
    load(); // muat sekali saat panel pertama tampil; load stabil karena useCallback dengan dependensi kosong, jadi effect tidak berulang
  // Dependensi efek [load]: efek dijalankan ulang bila nilainya berubah.
  }, [load]);

  // True bila ada tugas yang masih pending/processing. `(items ?? [])` = bila items null, pakai array kosong agar `.some` aman; `.some` = true bila ada satu saja yang cocok.
  const hasActive = (items ?? []).some((i) => isQueueActive(i.status));
  // Efek polling: tidak ada tugas aktif -> `return` lebih awal (tidak ada timer). Ada -> pasang timer yang memanggil load tiap POLL_MS; fungsi yang di-return membersihkan timer saat
  // hasActive berubah atau komponen dicopot. Satu-satunya polling di file ini; pemuatan berkala inilah yang dipakai mendeteksi tugas apply yang baru selesai (tanpa polling tambahan).
  useEffect(() => {
    if (!hasActive) return; // tanpa tugas aktif tidak perlu polling; keluar tanpa membuat timer
    const t = window.setInterval(load, POLL_MS); // satu timer berulang tiap POLL_MS (15 detik) yang memanggil load; hanya ada satu timer polling di komponen ini
    return () => window.clearInterval(t); // cleanup: timer dihentikan saat tugas aktif habis atau komponen dilepas, supaya tidak bocor
  // Dependensi efek [hasActive, load]: efek dijalankan ulang bila nilainya berubah.
  }, [hasActive, load]);

  // Dua return awal: (1) pemuatan pertama berjalan dan belum ada galat -> jangan gambar apa pun (mencegah panel kosong berkedip); (2) berhasil dimuat tetapi kosong -> sembunyikan panel.
  if (items === null && !error) return null; // pemuatan pertama: jangan kedipkan panel kosong
  if (!error && items && items.length === 0) return null; // berhasil dimuat tetapi kosong: sembunyikan panel supaya halaman Lamaran tidak punya kotak kosong

  // Peta JSX: <section aria-labelledby="queue-heading"> (bagian halaman yang diberi nama oleh judul "Antrean Agen" untuk pembaca layar; `mt-6` jarak atas agar panel di bawah papan lamaran).
  // 1. Baris judul + tombol "Muat ulang" (ikon berputar saat `refreshing`, tombol nonaktif selama itu).
  // 2. Paragraf penjelasan.
  // 3. Kotak galat (role="alert") + tombol "Coba lagi" bila `error` terisi.
  // 4. <ul aria-live="polite">: satu <li> per tugas. Isi tiap kartu: jenis tugas, "judul · perusahaan" (bila ada), lencana status, waktu relatif + petunjuk,
  //    dan bagi tugas gagal sebuah <details> "Detail teknis untuk pengelola" berisi error_message mentah (font-mono).
  // Ekspresi `kondisi && <tag/>` = tampilkan hanya bila benar; `<>...</>` = Fragment pembungkus tanpa elemen.
  return (
    // Bagian halaman (kelas Tailwind).
    <section aria-labelledby="queue-heading" className="mt-6 rounded-2xl border-2 border-[#999999] bg-white p-4">
      {/* Baris judul dan tombol Muat ulang. */}
      <div className="flex items-center justify-between gap-3">
        {/* Judul bagian; id dipakai aria-labelledby pada section agar pembaca layar menyebut nama bagian. */}
        <h2 id="queue-heading" className="flex items-center gap-2 text-base font-bold">
          {/* Ikon robot dan teks judul. */}
          <Bot className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" /> Antrean Agen
        </h2>
        {/* Tombol Muat ulang: memanggil load; nonaktif saat refreshing. */}
        <button
          // Jenis button (bukan submit form).
          type="button"
          // Saat diklik: load.
          onClick={load}
          // Mati bila: refreshing.
          disabled={refreshing}
          // Kelas tampilan (Tailwind CSS).
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm text-muted-foreground hover:text-foreground disabled:opacity-60"
        >
          {/* Ikon berputar saat memuat dan teks tombol. */}
          <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" /> Muat ulang
        </button>
      </div>
      {/* Paragraf penjelasan isi panel. */}
      <p className="mt-0.5 text-sm text-muted-foreground">
        {/* Penjelasan: pengisian tanpa persetujuan berhenti sebelum tombol kirim; pengiriman akhir lewat halaman Persetujuan. */}
        Tugas yang dijalankan agen, misalnya mengisi formulir lowongan. Pengisian tanpa persetujuan berhenti sebelum tombol kirim; untuk mengirim akhir, gunakan halaman Persetujuan.
      </p>

      {/* Kotak galat tampil hanya bila error terisi; role alert dibacakan segera oleh pembaca layar. */}
      {error && (
        // Paragraf (pesan galat atau peringatan (role alert); kelas Tailwind).
        <p role="alert" className="mt-3 rounded-xl border-2 border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {/* Pesan galat dan tombol Coba lagi (memanggil load). */}
          {error} <button type="button" onClick={load} className="font-semibold underline">Coba lagi</button>
        </p>
      )}

      {/* Daftar tugas; aria-live polite membuat pembaca layar mengumumkan perubahan daftar tanpa memotong ucapan. */}
      <ul className="mt-3 space-y-2" aria-live="polite">
        {/* map = perulangan (setara @foreach): satu kartu per tugas; tiap tugas dihitung dulu status tampilannya. */}
        {(items ?? []).map((q) => {
          // Derivasi status tampilan per tugas (di dalam .map, sebelum `return` JSX):
          // - fieldsFilled : jumlah isian terisi menurut log (undefined bila tidak diketahui).
          // - testMode     : tugas email selesai tetapi tidak dikirim karena mode uji.
          // - needsManual  : tugas apply selesai tetapi tidak ada isian terisi.
          // - isSent       : tugas completed dan log menunjukkan lamaran terkirim.
          // - isFilledBeforeSubmit : tugas apply/extension_apply completed, belum terbukti terkirim.
          // - shown        : status tampilan akhir = "needs_manual" bila testMode/needsManual, "filled_only" bila isFilledBeforeSubmit, selain itu status asli (rantai ternary = if-elseif satu ekspresi).
          // Status yang tampil: "completed" milik tugas apply tanpa isian terisi tidak ditampilkan sebagai sukses,
          // dan tugas apply/extension_apply yang berhenti sebelum kirim memakai warna amber agar tidak dikira terkirim.
          const fieldsFilled = fieldsFilledByQueue?.[q.id];
          // Email yang tidak dikirim karena mode uji juga tidak tampil hijau.
          const testMode = isEmailTestMode(q.status, q.job_type, q.email_test_mode);
          const needsManual = isQueueNeedsManual(q.status, q.job_type, fieldsFilled); // hitung dari status, jenis tugas, dan jumlah isian terisi
          // `=== true` (bukan sekadar truthy) sengaja: nilai di peta bertipe `true` dan hanya ada bila terkirim.
          const isSent = q.status === "completed" && sentByQueue?.[q.id] === true;
          // Tugas apply atau extension_apply yang completed, belum terbukti terkirim, dan bukan perlu-manual: ditampilkan kuning "(belum terkirim)".
          const isFilledBeforeSubmit =
            // Sambungan kondisi: apply atau extension_apply.
            q.status === "completed" && !needsManual && !isSent && (q.job_type === "apply" || q.job_type === "extension_apply");
          const shown = testMode || needsManual ? "needs_manual" : isFilledBeforeSubmit ? "filled_only" : q.status; // rantai ternary: perlu manual lebih dulu, lalu terisi-belum-kirim, selain itu status asli dari database
          // Mulai mengembalikan tampilan (JSX).
          return (
          // Butir daftar (key unik untuk React; kelas Tailwind).
          <li key={q.id} className="rounded-xl border-2 border-[#E0E0E0] bg-[#F5F5F5] p-3">
            {/* Baris atas kartu: jenis tugas dan judul lowongan di kiri, lencana status di kanan. */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              {/* Kolom kiri; min-w-0 + truncate agar teks panjang dipotong. */}
              <div className="min-w-0">
                {/* Nama jenis tugas dalam bahasa Indonesia (queueTypeLabel). */}
                <p className="truncate text-sm font-semibold">{queueTypeLabel(q.job_type)}</p>
                {/* Judul lowongan dan perusahaan, hanya bila data lowongan berhasil ikut dimuat. */}
                {q.job && <p className="truncate text-sm text-muted-foreground">{q.job.title} · {q.job.company}</p>}
              </div>
              {/* Lencana status: warna dari TONE menurut status tampilan; cadangan abu-abu bila status tidak dikenal. */}
              <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold ${TONE[shown] ?? "bg-gray-100 text-gray-800 border-gray-300"}`}>
                {/* Ikon status dan label: "Terkirim" bila log membuktikan terkirim, selain itu label dari queueDisplayLabel plus penanda belum terkirim bila perlu. */}
                <StatusIcon status={shown} /> {isSent ? "Terkirim" : <>{queueDisplayLabel(q.status, q.error_message, q.job_type, fieldsFilled, q.email_test_mode)}{isFilledBeforeSubmit ? " (belum terkirim)" : ""}</>}
              </span>
            </div>
            {/* Baris petunjuk di bawah kartu. */}
            <p className="mt-1.5 text-xs text-muted-foreground">
              {/* Waktu relatif ("5 menit lalu") lalu petunjuk menurut status; tugas yang terbukti terkirim memakai kalimat tetap. */}
              {relativeTime(q.created_at)} · {isSent ? "Agen sudah menekan kirim dan lamaran terkirim. Buktinya ada di kartu lamaran." : queueStatusHint(q.status, q.job_type, q.error_message, fieldsFilled, q.email_test_mode)}
            </p>
            {/* Detail galat hanya untuk tugas gagal yang punya pesan galat. */}
            {q.status === "failed" && q.error_message && (
              // Bagian lipat (kelas Tailwind).
              <details className="mt-1.5 text-xs text-muted-foreground">
                {/* Ringkasan yang bisa diklik untuk membuka detail (elemen details bawaan HTML). */}
                <summary className="cursor-pointer">Detail teknis untuk pengelola</summary>
                {/* Pesan galat mentah dari worker; font-mono dan break-words agar teks panjang tidak melebarkan kartu. */}
                <p className="mt-1 break-words font-mono">{q.error_message}</p>
              </details>
            )}
          </li>
          );
        })}
      </ul>
    </section>
  );
}

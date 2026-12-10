/**
 * ============================================================================================
 * SavedAnswers.tsx : daftar "Jawaban formulir tersimpan" di halaman Pengaturan (lihat, ubah, hapus)
 * ============================================================================================
 *
 * PERAN FILE
 * Saat agen mengisi formulir lowongan dan menemui pertanyaan yang tidak bisa dijawab dari profil (misalnya ekspektasi gaji),
 * pengguna menjawabnya di kartu /approvals dan jawabannya disimpan di tabel `user_form_answers` agar tidak ditanyakan lagi.
 * Komponen ini menampilkan semua jawaban tersimpan itu dalam daftar ringkas yang bisa dibuka per item, dengan kolom cari bila
 * jumlahnya banyak, tombol "Tampilkan semua", serta tombol Ubah dan Hapus (hapus meminta konfirmasi). Komponen mengelola
 * tiga keadaan awal: memuat, tabel belum ada (migrasi belum dijalankan), dan gagal memuat.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipakai oleh src/routes/settings.tsx (<SavedAnswers />, tanpa props).
 *   - Data: listAnswers(), saveAnswers(), deleteAnswer(), describeAnswerError() di src/services/formAnswerService.ts, yang membaca
 *     dan menulis tabel user_form_answers lewat klien Supabase dengan sesi login pengguna sendiri (RLS membatasi hanya baris sendiri).
 *   - Logika tampilan murni (pencarian, potong 8 baris, kalimat jumlah): src/lib/savedAnswersView.ts.
 *   - Jawaban dibuat di kartu AgentQuestions.tsx (halaman /approvals); worker membaca tabel yang sama untuk lowongan berikutnya.
 *
 * ANALOGI LARAVEL / MYSQL
 *   Seperti halaman CRUD kecil untuk model UserFormAnswer: listAnswers ~ UserFormAnswer::latest('updated_at')->limit(500)->get(),
 *   saveAnswers ~ updateOrCreate(), deleteAnswer ~ ->delete(). Perbedaannya, filter "milik pengguna ini saja" tidak ditulis di kode
 *   ini: database sendiri yang menegakkannya lewat RLS (Row Level Security), seperti global scope yang menempel di model.
 *
 * DAFTAR ISI
 *   - SAVED_ANSWERS_EMPTY_TEXT : teks bila belum ada jawaban (diekspor, dipakai tes).
 *   - BUTTON                   : kelas Tailwind tombol netral.
 *   - SavedAnswers             : komponen utama (default export): 11 state, focusAfter, toggle, load, startEdit, saveEdit, remove, JSX.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   1. "Kenapa sesudah simpan atau hapus daftar tidak dimuat ulang dari database?"
 *      Daftar di state diperbarui langsung (setRows dengan fungsi updater) agar layar tidak berkedip dan posisi gulir/fokus tetap.
 *      Konsekuensi yang perlu diketahui: urutan tidak diurut ulang menurut updated_at sampai halaman dimuat lagi.
 *   2. "Apa gunanya requestAnimationFrame di focusAfter?"
 *      Fokus keyboard dipindah SESUDAH React selesai menggambar ulang (tombol yang tadi ditekan sudah hilang). Tanpa itu fokus bisa
 *      jatuh ke <body> dan pengguna keyboard/pembaca layar kehilangan posisi (perbaikan aksesibilitas REQ-053).
 *   3. "Kenapa kolom user_id tidak dikirim dari komponen ini?"
 *      saveAnswers mengambilnya dari sesi login (supabase.auth.getUser) dan RLS menolak user_id yang berbeda, jadi komponen tidak
 *      bisa menulis atas nama orang lain.
 *   4. "Kenapa semua `if (...) return` di tengah komponen aman dari aturan Hooks?"
 *      Semua hook (useId, useState, useEffect) dipanggil lebih dulu di bagian atas, sehingga urutannya tetap sama di tiap render.
 */

// React = pustaka UI. useState = variabel milik komponen (setX(nilai) menyimpan nilai baru DAN memicu render ulang: fungsi komponen dipanggil
// lagi, hasil JSX dibandingkan dengan yang lama, hanya selisih yang diubah di browser). useEffect = kode yang jalan SESUDAH tampil, dan jalan
// ulang bila nilai di array dependensi berubah ([] = sekali saja). useId = ID unik stabil untuk id elemen dan atribut aria.
import { useEffect, useId, useState } from "react";
// lucide-react = pustaka ikon SVG; tiap ikon adalah komponen. ChevronDown = panah buka/tutup baris, Pencil = ubah, Trash2 = hapus,
// Search = kaca pembesar kolom cari, Loader2 = spinner, AlertCircle = galat.
import { AlertCircle, ChevronDown, Loader2, Pencil, Search, Trash2 } from "lucide-react";
// Dari src/lib/formQuestions.ts: ANSWERS_TABLE_MISSING_TEXT = pesan bila tabel belum ada; MAX_ANSWER_LENGTH = batas panjang jawaban (2000 karakter,
// sama dengan constraint kolom di database). Alias "@/" = folder src/.
import { ANSWERS_TABLE_MISSING_TEXT, MAX_ANSWER_LENGTH } from "@/lib/formQuestions";
// Dari src/services/formAnswerService.ts (lapisan akses data, mirip kelas Repository/Service di Laravel):
//  - AnswersTableMissingError : galat khusus "tabel user_form_answers belum ada" (dibedakan lewat instanceof).
//  - listAnswers / saveAnswers / deleteAnswer : SELECT, UPSERT, DELETE pada tabel jawaban tersimpan.
//  - describeAnswerError(err, cadangan) : galat -> pesan Indonesia; memakai kalimat cadangan bila galat tidak dikenali.
//  - type SavedAnswer         : bentuk satu baris jawaban (id, question_key, question_label, answer, updated_at); hanya tipe, hilang saat build.
import {
  AnswersTableMissingError, // galat khusus: tabel jawaban belum ada di database (migrasi belum dijalankan)
  deleteAnswer, // hapus satu jawaban (DELETE ... WHERE id = ...)
  describeAnswerError, // ubah galat apa pun menjadi kalimat Indonesia yang aman ditampilkan
  listAnswers, // ambil daftar jawaban milik pengguna (SELECT ... ORDER BY updated_at DESC LIMIT 500)
  saveAnswers, // simpan atau timpa jawaban (UPSERT pada user_id + question_key)
  type SavedAnswer, // tipe baris jawaban; kata type berarti hanya dipakai saat build, tidak ada di hasil akhir
// Akhir impor dari "@/services/formAnswerService".
} from "@/services/formAnswerService";
// Dari src/lib/savedAnswersView.ts (fungsi murni tanpa React):
//  - SAVED_ANSWERS_SEARCH_MIN : kolom cari baru tampil mulai jumlah ini (6).
//  - filterSavedAnswers(rows, query) : saring baris yang label/jawabannya memuat semua kata ketikan (tanpa peduli huruf besar-kecil dan aksen).
//  - visibleSavedAnswers(...) : pilih baris yang tampil (8 pertama, atau semua bila mencari/showAll) dan hitung yang tersembunyi.
//  - savedAnswersCountText    : kalimat jumlah, mis. "12 jawaban tersimpan" atau "3 dari 12 jawaban cocok".
import {
  SAVED_ANSWERS_SEARCH_MIN, // jumlah baris minimum agar kolom pencarian tampil
  filterSavedAnswers, // fungsi penyaring: baris yang pertanyaan atau jawabannya mengandung kata pencarian
  savedAnswersCountText, // kalimat keterangan jumlah: "N jawaban tersimpan" tanpa pencarian, "M dari N jawaban cocok" saat mencari
  visibleSavedAnswers, // fungsi pemotong daftar ke baris yang boleh tampil (8 teratas ditambah keepIds)
// Akhir impor dari "@/lib/savedAnswersView".
} from "@/lib/savedAnswersView";

// Teks tampilan bila tabel sudah ada tetapi pengguna belum punya jawaban tersimpan. `export` agar tes dapat membandingkannya.
export const SAVED_ANSWERS_EMPTY_TEXT =
  "Belum ada jawaban tersimpan. Jawaban muncul di sini setelah kamu menjawab pertanyaan agen di halaman Persetujuan."; // kalimat yang tampil saat belum ada jawaban tersimpan (tes membaca teks ini persis)

// String kelas Tailwind CSS untuk tombol netral (Ubah, Hapus, Batal, Tampilkan semua, Coba lagi). `min-h-11` = tinggi sentuh 44 px;
// `disabled:` = gaya saat tombol dimatikan.
const BUTTON =
  "inline-flex min-h-11 items-center gap-1.5 rounded-lg border-2 border-black/[8%] bg-black/[4%] px-3 text-sm hover:bg-black/[7%] transition disabled:cursor-not-allowed disabled:opacity-60"; // kelas Tailwind bersama untuk tombol sekunder (tinggi min 44 px agar mudah disentuh)

/**
 * Komponen utama (default export, tanpa props). (Deskripsi singkat dari penulis awal ada di blok komentar tepat di bawah ini.)
 *
 * Alur tiap render: (1) siapkan id dan state; (2) effect memuat daftar sekali saat tampil; (3) pilih SATU dari lima tampilan awal
 * berdasarkan state: tabel belum ada, gagal memuat, sedang memuat (rows null), daftar kosong, atau daftar berisi; (4) untuk daftar berisi,
 * hitung hasil saring dan potong, lalu gambar JSX.
 *
 * Efek samping: SELECT, UPSERT, dan DELETE ke tabel user_form_answers lewat formAnswerService; memindahkan fokus keyboard (focusAfter).
 * Kalau diubah: menaruh hook (useState/useEffect) di bawah salah satu `if (...) return` membuat urutan hook berubah antar render dan React melempar galat.
 */
/**
 * Jawaban formulir yang tersimpan (tabel user_form_answers), untuk dilihat, diubah, dan dihapus. Agen memakai
 * jawaban ini lagi saat menemui pertanyaan yang sama di lowongan lain. Dibaca dengan sesi pengguna sendiri.
 */
export default function SavedAnswers() {
  // Awalan ID unik untuk instance komponen ini; dipakai membentuk id tombol buka baris (`${uid}-toggle-<id>`), panel, keterangan jumlah, dan textarea.
  const uid = useId();
  // ---- State komponen (bentuk: const [nilai, setNilai] = useState(awal)) ----
  // `useState<A | null>(null)` = generics: menyebut tipe nilai state agar compiler tahu persisnya.
  // rows       : daftar jawaban; null = belum dimuat (menampilkan "Memuat jawaban...").
  const [rows, setRows] = useState<SavedAnswer[] | null>(null);
  // loadError  : pesan bila gagal memuat; "" = tidak ada galat.
  const [loadError, setLoadError] = useState("");
  // missing    : tabel user_form_answers belum ada di database (migrasi belum dijalankan).
  const [missing, setMissing] = useState(false);
  // editingId  : id baris yang sedang disunting (hanya satu pada satu waktu), atau null.
  const [editingId, setEditingId] = useState<string | null>(null);
  // draft      : isi textarea saat menyunting.
  const [draft, setDraft] = useState("");
  // confirmId  : id baris yang sedang menunggu konfirmasi "Ya, hapus", atau null.
  const [confirmId, setConfirmId] = useState<string | null>(null);
  // busyId     : id baris yang sedang disimpan atau dihapus (menonaktifkan tombol baris itu dan menampilkan spinner), atau null.
  const [busyId, setBusyId] = useState<string | null>(null);
  // rowError   : galat per baris { id, message }; id menentukan di baris mana pesan ditampilkan. null = tidak ada.
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);
  // openIds    : himpunan id baris yang sedang dibuka. `ReadonlySet<string>` = Set yang tidak boleh diubah langsung (selalu bikin Set baru agar React
  //              mendeteksi perubahan). Argumen `() => new Set()` = "lazy initializer": fungsi dijalankan sekali saat pertama, bukan tiap render.
  // REQ-049: daftar ringkas yang dibuka per item, dengan pencarian dan Tampilkan semua (lib/savedAnswersView.ts).
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(() => new Set());
  // query      : ketikan kolom cari.
  const [query, setQuery] = useState("");
  // showAll    : pengguna menekan "Tampilkan semua" sehingga tidak dipotong 8 baris.
  const [showAll, setShowAll] = useState(false);

  /**
   * Memindahkan fokus keyboard sesudah sebuah tombol hilang dari layar (perbaikan aksesibilitas).
   *
   * @param id  id baris yang tombol pembukanya harus difokuskan, atau null bila harus ke keterangan jumlah.
   * Langkah: window.requestAnimationFrame menunda ke sebelum gambar layar berikutnya (artinya React sudah menggambar ulang DOM); lalu cari elemen
   * `${uid}-toggle-<id>`; bila tidak ada (id null atau baris sudah hilang), pakai elemen keterangan jumlah `${uid}-count`; `target?.focus()` memfokuskan
   * bila elemen ditemukan. Ekspresi `(a && b) || c`: bila a falsy atau b null, jatuh ke c.
   * Kalau diubah: bila requestAnimationFrame dihapus, elemen yang dicari mungkin belum ada/sudah usang, dan fokus jatuh ke <body>.
   */
  // STATUS REQ-053: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/reviewPolish.test.ts, e2e settings.spec) | E2E BELUM
  // Fokus tidak boleh jatuh ke body sesudah tombol yang ditekan hilang (Simpan/Batal sunting, Ya hapus): pindahkan
  // ke tombol pembuka baris itu, atau sesudah hapus ke baris berikutnya (atau keterangan jumlah bila daftar habis).
  const focusAfter = (id: string | null) =>
    window.requestAnimationFrame(() => { // tunda ke frame berikutnya: pada saat itu React sudah menggambar ulang dan elemen yang dicari sudah ada
      const target = (id && document.getElementById(`${uid}-toggle-${id}`)) || document.getElementById(`${uid}-count`); // id elemen memakai uid unik dari useId; bila tidak ketemu, jatuh ke keterangan jumlah
      target?.focus(); // memfokuskan elemen supaya pengguna keyboard dan pembaca layar tidak kehilangan posisi
    });

  /**
   * Membuka atau menutup satu baris. `setOpenIds((prev) => ...)` = bentuk "updater function": React memberi nilai terbaru sebagai `prev`.
   * Membuat Set baru (`new Set(prev)`) lalu menambah/menghapus id; Set lama tidak diubah karena React hanya memicu render ulang bila objeknya baru.
   */
  const toggle = (id: string) =>
    setOpenIds((prev) => { // updater function: React memberi nilai terbaru sebagai prev, aman walau dua klik cepat beruntun
      const next = new Set(prev); // salin Set lama; Set tidak boleh diubah langsung agar React melihat objek baru dan menggambar ulang
      if (next.has(id)) next.delete(id); // bila id sudah terbuka, tutup dengan menghapusnya
      else next.add(id); // bila belum terbuka, buka dengan menambahkannya
      return next; // kembalikan Set baru sebagai state berikutnya
    });

  /**
   * Memuat daftar jawaban dari database. Langkah: kosongkan loadError, set rows null (tampilan "Memuat..."), lalu listAnswers() (SELECT ... ORDER BY updated_at DESC
   * LIMIT 500 pada tabel user_form_answers, difilter RLS untuk pengguna sendiri). `.then(setRows)` menerima setter langsung sebagai callback. `.catch`: bila galatnya
   * AnswersTableMissingError, set missing; selain itu set pesan umum "belum bisa dimuat". Juga dipakai tombol "Coba lagi".
   */
  const load = () => {
    setLoadError(""); // kosongkan pesan galat lama sebelum memuat ulang
    setRows(null); // null = belum dimuat; memicu tampilan "Memuat jawaban..."
    listAnswers() // panggil service; di Laravel padanannya Model::where(user)->orderByDesc(updated_at)->limit(500)->get()
      .then(setRows) // hasil sukses langsung dipakai sebagai state rows
      .catch((err) => { // bila promise ditolak
        if (err instanceof AnswersTableMissingError) setMissing(true); // tabel belum ada: tampilkan pesan khusus, bukan galat umum
        else setLoadError("Jawaban tersimpan belum bisa dimuat. Coba lagi."); // galat lain (jaringan, 5xx): pesan umum plus tombol Coba lagi
      });
  };
  // Effect saat komponen pertama tampil (dependensi [] = sekali): memuat daftar. Padanan: memanggil controller index() saat halaman dibuka.
  useEffect(() => { load(); }, []);

  /**
   * Mulai menyunting satu baris: buka barisnya, tandai editingId, isi draft dengan jawaban sekarang, tutup konfirmasi hapus, dan hapus galat baris.
   * `new Set(prev).add(row.id)` = salin Set lalu tambah id (Set.add mengembalikan Set itu sendiri).
   */
  const startEdit = (row: SavedAnswer) => {
    setOpenIds((prev) => new Set(prev).add(row.id)); // buka baris itu agar editor tampak (salin Set lama lalu tambah id)
    setEditingId(row.id); // tandai baris yang sedang disunting
    setDraft(row.answer); // isi kotak sunting dengan jawaban yang tersimpan sekarang
    setConfirmId(null); // tutup konfirmasi hapus bila sedang terbuka di baris lain
    setRowError(null); // hapus galat baris sisa percobaan sebelumnya
  };

  /**
   * Menyimpan jawaban yang disunting.
   *
   * Langkah: (1) `draft.trim()`; (2) kosong -> galat baris "Isi jawaban ini." dan berhenti; (3) lebih dari MAX_ANSWER_LENGTH -> galat panjang dan berhenti;
   * (4) busy -> saveAnswers([{ question_key, question_label, answer }]) = UPSERT dengan batas unik (user_id, question_key), jadi menimpa jawaban lama;
   * (5) sukses: perbarui salinan lokal (answer dan updated_at), tutup mode sunting, pindahkan fokus; (6) galat: pesan lewat describeAnswerError;
   * (7) finally: busyId null.
   *
   * Catatan perilaku: daftar lokal diperbarui langsung tanpa mengurutkan ulang, sedangkan server mengurutkan menurut updated_at. Setelah halaman dimuat ulang,
   * baris yang baru disunting berpindah ke atas.
   * Kalau diubah: melewati pengecekan panjang di sini tetap aman karena saveAnswers dan constraint database menolaknya juga, tetapi pesannya lebih umum.
   */
  const saveEdit = async (row: SavedAnswer) => {
    const answer = draft.trim(); // buang spasi di awal dan akhir sebelum dicek dan disimpan
    // `return setRowError(...)`: keluar dari fungsi sambil memanggil setter (hasilnya undefined). Dua validasi ini mencegah panggilan jaringan yang pasti ditolak.
    if (!answer) return setRowError({ id: row.id, message: "Isi jawaban ini." });
    if (answer.length > MAX_ANSWER_LENGTH) return setRowError({ id: row.id, message: `Jawaban terlalu panjang. Maksimal ${MAX_ANSWER_LENGTH} karakter.` }); // batas panjang sama dengan batas di database (MAX_ANSWER_LENGTH); service juga menolak, ini hanya agar pesannya jelas
    setBusyId(row.id); // tombol baris dikunci selama menyimpan
    setRowError(null); // hapus galat lama
    try { // try/catch/finally: simpan memanggil jaringan dan bisa melempar galat
      // Satu elemen array berisi kunci pertanyaan, label, dan jawaban baru. user_id diambil dari sesi login di dalam saveAnswers (bukan dikirim dari sini).
      await saveAnswers([{ question_key: row.question_key, question_label: row.question_label, answer }]);
      // Perbarui salinan lokal tanpa memuat ulang: `.map` mengganti baris yang id-nya sama dengan salinan baru (`{ ...r, answer, updated_at }` = spread: salin
      // semua properti r lalu timpa dua properti); baris lain dibiarkan. `list ?? []` melindungi bila list null.
      setRows((list) => (list ?? []).map((r) => (r.id === row.id ? { ...r, answer, updated_at: new Date().toISOString() } : r)));
      // Tutup mode sunting; tanpa baris ini editor tetap terbuka setelah tersimpan.
      setEditingId(null);
      focusAfter(row.id); // fokus pindah ke tombol pembuka baris, karena tombol Simpan hilang dari layar
    } catch (err) { // galat dari service (jaringan, RLS, batas panjang di database)
      setRowError({ id: row.id, message: describeAnswerError(err, "Jawaban belum bisa disimpan. Coba lagi.") }); // pesan galat ditempel pada baris yang bersangkutan saja, bukan seluruh daftar
    } finally { // finally jalan pada sukses maupun galat
      setBusyId(null); // buka kunci tombol baris
    }
  };

  /**
   * Menghapus satu jawaban (dipanggil dari tombol "Ya, hapus" sesudah konfirmasi).
   *
   * Langkah: busy -> deleteAnswer(id) = DELETE FROM user_form_answers WHERE id = ... (RLS membatasi hanya baris milik sendiri) -> hitung tetangga untuk fokus
   * (baris sesudahnya, kalau tidak ada baris sebelumnya, kalau tidak ada null) -> buang baris dari daftar lokal (`filter`) -> pindahkan fokus -> tutup konfirmasi.
   * Galat: pesan lewat describeAnswerError; finally: busyId null.
   * Catatan: tetangga dihitung dari seluruh `rows`, bukan hanya baris yang tampil; bila tetangga tidak sedang tampil (hasil saring atau dipotong 8 baris), pencarian
   * elemennya gagal dan fokus jatuh ke keterangan jumlah.
   * Efek samping: menghapus baris di database secara permanen. Kalau diubah: menghapus langkah konfirmasi (confirmId) membuat satu klik langsung menghapus.
   */
  const remove = async (row: SavedAnswer) => {
    setBusyId(row.id); // kunci tombol baris selama menghapus
    setRowError(null); // hapus galat baris lama
    try { // try/catch/finally: penghapusan memanggil jaringan
      await deleteAnswer(row.id); // DELETE di database; bila gagal, melempar galat dan baris di bawah tidak jalan sehingga daftar tidak berubah
      const list = rows ?? []; // daftar sekarang (bukan yang disaring); rows tidak null di titik ini
      const at = list.findIndex((r) => r.id === row.id); // posisi baris yang dihapus di daftar
      // Rantai `??` (nullish coalescing): pakai elemen berikutnya; bila tidak ada (undefined), pakai elemen sebelumnya; bila tidak ada juga, null.
      const neighbour = list[at + 1] ?? list[at - 1] ?? null;
      setRows((current) => (current ?? []).filter((r) => r.id !== row.id)); // buang baris dari salinan lokal tanpa memuat ulang dari server
      focusAfter(neighbour?.id ?? null); // pindahkan fokus ke tetangga supaya tidak jatuh ke body
      setConfirmId(null); // tutup konfirmasi hapus
    } catch (err) { // galat dari service
      setRowError({ id: row.id, message: describeAnswerError(err, "Jawaban belum bisa dihapus. Coba lagi.") }); // pesan galat pada baris itu; baris tidak dibuang
    } finally { // finally selalu jalan
      setBusyId(null); // buka kunci tombol baris
    }
  };

  // ---- Tampilan awal: dipilih berurutan, yang pertama cocok langsung dikembalikan (return dini). Semua hook sudah dipanggil di atas. ----
  // 1. Tabel belum ada -> pesan kuning.
  if (missing) {
    return <p role="status" className="mt-4 rounded-lg border-2 border-amber-200 bg-amber-50 p-2 text-sm text-amber-800">{ANSWERS_TABLE_MISSING_TEXT}</p>; // kasus 1: tabel belum ada; pesan kuning, tidak ada tombol
  }
  // 2. Gagal memuat -> pesan merah dan tombol "Coba lagi" yang memanggil load.
  if (loadError) {
    // Mulai mengembalikan tampilan (JSX).
    return (
      // Wadah (pesan galat atau peringatan (role alert); kelas Tailwind).
      <div role="alert" className="mt-4 flex flex-wrap items-center gap-3 text-sm text-red-700">
        {/* Pesan galat (span) dan tombol Coba lagi di sampingnya. */}
        <span className="inline-flex items-center gap-1.5"><AlertCircle className="h-4 w-4" aria-hidden="true" /> {loadError}</span>
        {/* Tombol Coba lagi memanggil load: kosongkan error, muat ulang dari database. */}
        <button type="button" onClick={load} className={BUTTON}>Coba lagi</button>
      </div>
    );
  }
  // 3. Belum dimuat -> "Memuat jawaban..." dengan spinner.
  if (rows === null) {
    // Mulai mengembalikan tampilan (JSX).
    return (
      // Paragraf (pesan status (role status); kelas Tailwind).
      <p role="status" className="mt-4 inline-flex items-center gap-2 text-sm text-muted-foreground">
        {/* Spinner dan teks sementara pemuatan berlangsung. */}
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Memuat jawaban...
      </p>
    );
  }
  // 4. Daftar kosong -> SAVED_ANSWERS_EMPTY_TEXT. Sesudah baris ini, `rows` pasti array berisi.
  if (rows.length === 0) return <p className="mt-4 text-sm text-muted-foreground">{SAVED_ANSWERS_EMPTY_TEXT}</p>;

  // filtered : baris yang cocok dengan ketikan pencarian (semua baris bila query kosong).
  // STATUS REQ-049: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/savedAnswersView.test.ts) | E2E BELUM
  const filtered = filterSavedAnswers(rows, query);
  // keepIds : id baris yang WAJIB tampil walau di luar 8 teratas: yang dibuka, yang disunting, dan yang menunggu konfirmasi hapus. `[...openIds]` = spread:
  // ubah Set menjadi array; `...(editingId ? [editingId] : [])` = sisipkan satu id hanya bila ada (spread array kosong tidak menambah apa pun).
  const keepIds = new Set([...openIds, ...(editingId ? [editingId] : []), ...(confirmId ? [confirmId] : [])]);
  // Destructuring dengan ganti nama: `rows: shown` mengambil properti rows tetapi menamainya `shown` (agar tidak bentrok dengan state `rows`).
  // shown = baris yang digambar; hidden = jumlah baris yang disembunyikan (menentukan tombol "Tampilkan semua").
  const { rows: shown, hidden } = visibleSavedAnswers(filtered, { query, showAll, keepIds });

  // ---- Struktur JSX daftar (kasus 5: daftar berisi) ----
  // <div> pembungkus berisi: (1) kolom cari bila jumlah baris >= SAVED_ANSWERS_SEARCH_MIN; (2) paragraf keterangan jumlah (aria-live="polite" agar pembaca layar
  // mengumumkan perubahan, tabIndex={-1} agar bisa difokuskan lewat kode oleh focusAfter); (3) <ul> baris-baris `shown.map(...)`; (4) tombol "Tampilkan semua (N)"
  // bila ada baris tersembunyi. Pola `{kondisi && <X/>}` = tampilkan X hanya bila kondisi benar (@if); `{a ? <A/> : <B/>}` = if/else.
  return (
    // Wadah (kelas Tailwind).
    <div className="mt-4 space-y-3">
      {/* Kolom cari hanya tampil bila baris cukup banyak (SAVED_ANSWERS_SEARCH_MIN); untuk daftar pendek pencarian hanya membuat layar ramai. */}
      {rows.length >= SAVED_ANSWERS_SEARCH_MIN && (
        // Wadah (kelas Tailwind).
        <div className="relative">
          {/* Ikon kaca pembesar dekoratif (aria-hidden), tidak menangkap klik. */}
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          {/* Input pencarian terkontrol (controlled input): value dari state query, onChange menulis balik ke state; tiap ketikan memicu render ulang dan penyaringan. */}
          <input
            // Jenis input: search.
            type="search"
            // Label untuk pembaca layar.
            aria-label="Cari jawaban tersimpan"
            // Teks petunjuk saat kosong.
            placeholder="Cari pertanyaan atau jawaban"
            // Nilai terkendali dari state: query.
            value={query}
            // Saat isian berubah: (e) => setQuery(e.target.value).
            onChange={(e) => setQuery(e.target.value)}
            // Kelas tampilan (Tailwind CSS).
            className="min-h-11 w-full rounded-xl border border-black/[12%] bg-white pl-9 pr-3 text-base md:text-sm focus:border-[#0A5BE0]/60 focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/10"
          />
        </div>
      )}
      {/* Keterangan jumlah. aria-live="polite" membuat pembaca layar mengumumkan perubahan jumlah; tabIndex -1 agar bisa difokuskan lewat kode (focusAfter). */}
      <p id={`${uid}-count`} tabIndex={-1} className="text-xs text-muted-foreground focus:outline-none" aria-live="polite">{savedAnswersCountText(rows.length, filtered.length, query)}</p>
      {/* Daftar baris hanya digambar bila ada baris untuk ditampilkan. */}
      {shown.length > 0 && (
        // Daftar (kelas Tailwind).
        <ul className="divide-y divide-black/[7%] overflow-hidden rounded-xl border border-black/[8%] bg-white">
          {/* map = perulangan: satu li per baris. Variabel di dalamnya dihitung per baris sebelum return. */}
          {shown.map((row) => {
            // ---- Di dalam callback map: satu baris daftar. Ini kode JavaScript biasa (di dalam kurung kurawal JSX), bukan markup. ----
            // editing : baris ini sedang disunting.
            const editing = editingId === row.id;
            // busy    : baris ini sedang menyimpan/menghapus.
            const busy = busyId === row.id;
            // error   : galat milik BARIS INI saja ("" bila galat milik baris lain). `rowError?.id` = optional chaining (aman bila rowError null).
            const error = rowError?.id === row.id ? rowError.message : "";
            // open    : baris terbuka bila ada di openIds, atau sedang disunting (baris yang disunting selalu terbuka).
            const open = openIds.has(row.id) || editing;
            // panelId : id panel isi baris; dipakai aria-controls pada tombol pembuka agar pembaca layar tahu tombol itu mengendalikan panel mana.
            const panelId = `${uid}-panel-${row.id}`;
            // Struktur satu baris <li key={row.id}> (key wajib unik agar React melacak daftar dengan benar):
            //   a. <button> pembuka: judul pertanyaan (terpotong), cuplikan jawaban saat tertutup, panah yang berputar saat terbuka. onClick membuka/menutup (tidak bereaksi saat menyunting).
            //   b. Bila open: panel. Mode sunting -> <textarea> (maxLength = MAX_ANSWER_LENGTH) + tombol Simpan dan Batal. Mode lihat -> teks jawaban + tombol Ubah dan Hapus;
            //      bila confirmId cocok, tombol berganti menjadi "Hapus jawaban ini?" + "Ya, hapus" + "Batal".
            //   c. Pesan galat baris (role="alert").
            return (
              // Butir daftar (key unik untuk React).
              <li key={row.id}>
                {/* Tombol judul baris: buka/tutup panel jawaban. aria-expanded memberi tahu pembaca layar apakah panel terbuka; aria-controls hanya diisi bila panel ada di DOM. */}
                <button
                  // Jenis button (bukan submit form).
                  type="button"
                  // Saat diklik: () => { if (!editing) toggle(row.id); }.
                  onClick={() => { if (!editing) toggle(row.id); }}
                  // Atribut aksesibilitas untuk pembaca layar.
                  aria-expanded={open}
                  // Atribut aksesibilitas untuk pembaca layar.
                  aria-controls={open ? panelId : undefined}
                  // ID elemen (dipakai label atau aria).
                  id={`${uid}-toggle-${row.id}`}
                  // Kelas tampilan (Tailwind CSS).
                  className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left hover:bg-black/[2.5%] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0A5BE0]/50"
                >
                  {/* Pembungkus teks judul dan pratinjau jawaban; min-w-0 + truncate agar teks panjang dipotong, bukan melebarkan layar. */}
                  <span className="min-w-0 flex-1">
                    {/* Teks pertanyaan (judul). title = tooltip berisi teks penuh. */}
                    <span className="block truncate text-sm font-medium" title={row.question_label}>{row.question_label}</span>
                    {/* Pratinjau jawaban satu baris, hanya saat baris tertutup. */}
                    {!open && <span className="block truncate text-xs text-muted-foreground">{row.answer}</span>}
                  </span>
                  {/* Panah yang berputar 180 derajat saat baris terbuka. */}
                  <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
                </button>
                {/* Panel isi baris: ada di DOM hanya saat open benar (sedang dibuka atau disunting). */}
                {open && (
                  // Wadah (kelas Tailwind).
                  <div id={panelId} className="px-3 pb-3">
                    {/* Cabang if/else: mode sunting (textarea) atau mode lihat (teks jawaban dan tombol Ubah/Hapus). */}
                    {editing ? (
                      // Wadah.
                      <div>
                        {/* Label tersembunyi secara visual (sr-only) tetapi dibacakan pembaca layar; htmlFor mengikat ke textarea lewat id. */}
                        <label htmlFor={`${uid}-${row.id}`} className="sr-only">Jawaban untuk: {row.question_label}</label>
                        {/* Textarea terkontrol: value dari draft, onChange menulis balik. maxLength mencegah ketikan melebihi batas; disabled saat menyimpan; aria-invalid bila ada galat. */}
                        <textarea
                          // ID elemen (dipakai label atau aria).
                          id={`${uid}-${row.id}`}
                          // Nilai terkendali dari state: draft.
                          value={draft}
                          // Saat isian berubah: (e) => setDraft(e.target.value).
                          onChange={(e) => setDraft(e.target.value)}
                          // Batas atribut input.
                          rows={3}
                          // Batas atribut input.
                          maxLength={MAX_ANSWER_LENGTH}
                          // Mati bila: busy.
                          disabled={busy}
                          // Atribut aksesibilitas untuk pembaca layar.
                          aria-invalid={!!error}
                          // Kelas tampilan (Tailwind CSS).
                          className="w-full rounded-lg bg-white border-2 border-black/[10%] px-3 py-2 text-base md:text-sm focus:border-[#0A5BE0]/50 focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/10 aria-[invalid=true]:border-red-400"
                        />
                        {/* Baris tombol Simpan dan Batal. */}
                        <div className="mt-1.5 flex flex-wrap gap-2">
                          {/* Tombol Simpan: menjalankan saveEdit(row); nonaktif saat busy. */}
                          <button type="button" onClick={() => saveEdit(row)} disabled={busy} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[#0A5BE0] px-4 text-sm font-semibold text-white hover:bg-[#0256d3] transition disabled:cursor-not-allowed disabled:opacity-60">
                            {/* Spinner saat menyimpan lalu teks Simpan. */}
                            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Simpan
                          </button>
                          {/* Tombol Batal: keluar dari mode sunting tanpa menyimpan, hapus galat baris, kembalikan fokus ke tombol pembuka baris. */}
                          <button type="button" onClick={() => { setEditingId(null); setRowError(null); focusAfter(row.id); }} disabled={busy} className={BUTTON}>Batal</button>
                        </div>
                      </div>
                    // Cabang kalau kondisi di atas salah.
                    ) : (
                      // Fragment: pembungkus tanpa elemen HTML.
                      <>
                        {/* Jawaban ditampilkan apa adanya; whitespace-pre-wrap menjaga baris baru, break-words memecah kata panjang. */}
                        <p className="whitespace-pre-wrap break-words text-sm text-foreground/85">{row.answer}</p>
                        {/* Baris tombol aksi: Ubah dan Hapus, atau konfirmasi hapus. */}
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          {/* Cabang if/else: tahap konfirmasi hapus (dua klik agar tidak terhapus tidak sengaja) atau tombol Ubah/Hapus biasa. */}
                          {confirmId === row.id ? (
                            // Fragment: pembungkus tanpa elemen HTML.
                            <>
                              {/* Pertanyaan konfirmasi. */}
                              <span className="text-xs">Hapus jawaban ini?</span>
                              {/* Tombol Ya, hapus: memanggil remove(row); aksi tidak bisa dibatalkan. */}
                              <button type="button" onClick={() => remove(row)} disabled={busy} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-red-600 px-3 text-sm font-semibold text-white hover:bg-red-700 transition disabled:cursor-not-allowed disabled:opacity-60">
                                {/* Spinner saat menghapus dan teks tombol. */}
                                {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Ya, hapus
                              </button>
                              {/* Tombol Batal konfirmasi: tutup konfirmasi, jawaban tidak berubah. */}
                              <button type="button" onClick={() => setConfirmId(null)} disabled={busy} className={BUTTON}>Batal</button>
                            </>
                          // Cabang kalau kondisi di atas salah.
                          ) : (
                            // Fragment: pembungkus tanpa elemen HTML.
                            <>
                              {/* Tombol Ubah: masuk mode sunting (startEdit). aria-label menyebut pertanyaannya agar pembaca layar membedakan tombol antarbaris. */}
                              <button type="button" onClick={() => startEdit(row)} className={BUTTON} aria-label={`Ubah jawaban: ${row.question_label}`}>
                                {/* Ikon pensil dan teks Ubah. */}
                                <Pencil className="h-4 w-4" aria-hidden="true" /> Ubah
                              </button>
                              {/* Tombol Hapus: buka konfirmasi (confirmId = id baris), belum menghapus. */}
                              <button type="button" onClick={() => { setConfirmId(row.id); setRowError(null); }} className={BUTTON} aria-label={`Hapus jawaban: ${row.question_label}`}>
                                {/* Ikon sampah dan teks Hapus. */}
                                <Trash2 className="h-4 w-4" aria-hidden="true" /> Hapus
                              </button>
                            </>
                          )}
                        </div>
                      </>
                    )}
                    {/* Galat baris hanya tampil pada baris yang bersangkutan (rowError.id sama dengan row.id). */}
                    {error && (
                      // Paragraf (pesan galat atau peringatan (role alert); kelas Tailwind).
                      <p role="alert" className="mt-1.5 flex items-center gap-1 text-xs text-red-600">
                        {/* Ikon peringatan dan teks galat; role alert dibacakan segera. */}
                        <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" /> {error}
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {/* Tombol Tampilkan semua hanya bila ada baris yang disembunyikan (daftar dipotong ke 8 teratas). */}
      {hidden > 0 && (
        // Tombol (bisa diklik; kelas Tailwind).
        <button type="button" onClick={() => setShowAll(true)} className={BUTTON}>
          {/* Teks tombol memuat jumlah semua baris hasil saring. */}
          Tampilkan semua ({filtered.length})
        </button>
      )}
    </div>
  );
}

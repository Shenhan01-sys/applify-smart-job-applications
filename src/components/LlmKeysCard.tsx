/*
 * ==========================================================================================================
 * LlmKeysCard.tsx : kartu "Kunci API Sendiri" (BYOK) di halaman Pengaturan
 * ==========================================================================================================
 *
 * PERAN FILE
 * BYOK = bring your own key. Pengguna boleh menempelkan kunci API LLM miliknya (OpenAI, Anthropic, Gemini,
 * OpenRouter, DeepSeek, dan lain-lain) supaya draf lamaran dibuat dengan kuncinya sendiri. Draf yang memakai kunci
 * pengguna tidak dihitung ke kuota draf bulanan (lihat LLM_KEYS_QUOTA_NOTE). Kartu menampilkan satu baris per
 * penyedia (ProviderRow): isian kunci, isian model, kotak persetujuan, tombol Simpan dan uji, Uji ulang, dan Hapus.
 * Kunci utuh hanya hidup di kolom isian dan di badan permintaan PUT; yang kembali dari server hanya 4 karakter
 * terakhir, dan server menyimpannya terenkripsi (catatan LLM_KEYS_STORAGE_NOTE).
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh:
 *   - src/routes/settings.tsx : <LlmKeysCard /> di dalam kartu "Kunci API Sendiri", HANYA bila flag antarmuka BYOK
 *     hidup (VITE_ENABLE_BYOK_UI, dibaca src/lib/appConfig.ts). Bawaannya mati; komponen dan backend tetap ada.
 * Memanggil:
 *   - src/services/automationApi.ts : getLlmKeys (GET /api/llm-keys), saveLlmKey (PUT /api/llm-keys/:provider),
 *     testLlmKey (POST /api/llm-keys/:provider/test), deleteLlmKey (DELETE /api/llm-keys/:provider).
 *     Sisi backend Fastify: backend/api/routes/llm-keys.ts.
 *   - src/lib/llmKeys.ts : registri penyedia (satu-satunya daftar penyedia di UI), pemeriksaan bentuk kunci dan model,
 *     penerjemah kode galat ke kalimat Indonesia, pembaca jawaban server.
 *
 * ANALOGI LARAVEL
 * Mirip halaman "API Keys" di dashboard: tiap penyedia satu baris tabel. Rute PUT /api/llm-keys/:provider setara
 * Route::put('/llm-keys/{provider}', ...) di routes/api.php. Kunci yang disimpan terenkripsi di server mirip cast
 * `encrypted` pada model Eloquent (hanya analogi; cara enkripsi sebenarnya ada di backend, bukan di file ini).
 * Pemeriksaan bentuk kunci di browser (precheckLlmKey) setara validasi sisi klien sebelum $request->validate() di server.
 *
 * KAMUS REACT SINGKAT (dijelaskan sekali di sini, detail di tempat pemakaian pertama)
 *   - Komponen : fungsi yang mengembalikan JSX (HTML di dalam JavaScript); mirip Blade component.
 *   - Props    : argumen komponen yang dilempar induk; mirip atribut/slot `<x-card :title="$t">`.
 *   - State    : variabel milik komponen (useState); bila berubah, fungsi komponen dipanggil lagi ("render ulang")
 *                dan layar diperbarui.
 *   - Hook     : fungsi berawalan `use`; hanya boleh dipanggil di tingkat atas komponen (tidak di dalam if/for) dan
 *                urutannya harus selalu sama.
 *
 * DAFTAR ISI
 *   INPUT_CLASS, PRIMARY_BUTTON, SECONDARY_BUTTON, DANGER_BUTTON : kelas Tailwind kolom isian dan tombol
 *   STATUS_STYLE               : warna lencana menurut status kunci (valid, invalid, none)
 *   NOTICE_STYLE               : warna catatan hasil menurut nada (ok, warn, error)
 *   LlmKeysCard (default)      : kartu induk; memuat daftar dan memilih satu dari empat keadaan tampilan
 *   Busy                       : tipe aksi yang sedang berjalan pada satu baris
 *   StatusBadge, SoonBadge     : lencana status dan lencana "Segera hadir"
 *   ProviderRow                : satu baris penyedia (submit, retest, remove)
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa kolom kunci dikosongkan begitu tombol Simpan ditekan, apa pun hasilnya?
 *   J: Supaya kunci hanya dipegang variabel lokal `typed` sampai permintaan selesai. Tidak tertinggal di state,
 *      tidak masuk penyimpanan browser, alamat halaman, atau teks pemberitahuan. Konsekuensinya: bila ditolak, pengguna
 *      menempel ulang kuncinya.
 *   T: Kenapa persetujuan harus dicentang setiap kali menyimpan?
 *   J: Data CV dan profil dikirim ke penyedia pilihan (bisa di luar negeri) dan tagihannya ditanggung pengguna.
 *      Persetujuan berlaku untuk satu penyimpanan: setConsent dengan nilai false dijalankan di setiap submit. Backend juga menolak
 *      tanpa persetujuan (kode consent_required).
 *   T: Apa yang terjadi bila kunci salah?
 *   J: Backend menghubungi penyedia sekali untuk memeriksa kunci. Bila ditolak, kunci TIDAK disimpan dan pengguna melihat
 *      "Kunci ditolak oleh penyedia ... Kunci ini tidak disimpan" (kode key_invalid di describeLlmKeyError).
 *   T: Kenapa ada precheckLlmKey di browser kalau backend juga memeriksa?
 *   J: Hanya untuk menghemat satu permintaan jaringan (bentuk kunci jelas salah). Backend tetap memeriksa ulang; pemeriksaan
 *      di browser bukan pengaman.
 */
// ---- IMPOR ----
// react = pustaka UI. Hook yang dipakai:
//   - useState : variabel "state"; mengubahnya lewat setter membuat komponen dirender ulang.
//   - useEffect: menjalankan kode SESUDAH komponen tampil, dan menjalankannya lagi bila isi array dependensinya berubah.
//                Array kosong `[]` berarti: hanya sekali, sesudah tampil pertama kali.
//   - useId    : membuat id unik yang stabil; dipakai agar label dan kolom isian saling terhubung walau ada banyak baris.
// `type FormEvent` = tipe event submit form; `type` di depan berarti hanya dipakai saat pengecekan tipe.
import { useEffect, useId, useState, type FormEvent } from "react";
// lucide-react = pustaka ikon SVG; tiap ikon adalah komponen React (<KeyRound className="h-4 w-4" />).
import { AlertCircle, CheckCircle2, ExternalLink, Info, KeyRound, Loader2, MinusCircle, RefreshCw, Trash2 } from "lucide-react";
// src/lib/llmKeys.ts: fungsi MURNI (tanpa efek samping, tanpa akses jaringan), teks, dan tipe untuk fitur BYOK. Dikelompokkan:
// konstanta teks, lalu fungsi, lalu tipe.
import {
  // Konstanta teks dan angka:
  //   LLM_KEYS_DISABLED_DELETE_TEXT = kalimat tambahan " Kunci yang sudah tersimpan tetap bisa dihapus." (diawali spasi
  //                                   karena disambung ke LLM_KEYS_DISABLED_TEXT)
  //   LLM_KEYS_DISABLED_TEXT = pesan bila fitur dimatikan server
  //   LLM_KEYS_LOAD_ERROR_TEXT = pesan bila daftar kunci gagal dimuat
  //   LLM_KEYS_QUOTA_NOTE / LLM_KEYS_STORAGE_NOTE = dua catatan tetap di atas daftar penyedia
  //   LLM_KEYS_UNAVAILABLE_TITLE / _TEXT = isi keadaan "Belum tersedia"
  //   LLM_KEY_STATUS_LABEL = kamus teks lencana per status (valid, invalid, none)
  //   LLM_MODEL_HINT / LLM_MODEL_REQUIRED_HINT = petunjuk di bawah isian model
  //   LLM_PROVIDER_SOON_LABEL / _TEXT = teks untuk penyedia yang belum diperiksa ("Segera hadir")
  //   MODEL_MAX_LENGTH = batas panjang nama model (100 karakter)
  LLM_KEYS_DISABLED_DELETE_TEXT,
  LLM_KEYS_DISABLED_TEXT, // pesan bila fitur kunci sendiri dimatikan server
  LLM_KEYS_LOAD_ERROR_TEXT, // pesan bila daftar kunci gagal dimuat
  LLM_KEYS_QUOTA_NOTE, // catatan: kunci sendiri tidak memakai kuota draf bulanan
  LLM_KEYS_STORAGE_NOTE, // catatan cara kunci disimpan
  LLM_KEYS_UNAVAILABLE_TEXT, // isi keadaan "belum tersedia"
  LLM_KEYS_UNAVAILABLE_TITLE, // judul keadaan "belum tersedia"
  LLM_KEY_STATUS_LABEL, // kamus teks lencana status kunci
  LLM_MODEL_HINT, // petunjuk di bawah isian model
  LLM_MODEL_REQUIRED_HINT, // petunjuk bila penyedia mewajibkan model
  LLM_PROVIDER_SOON_LABEL, // label "Segera hadir" untuk penyedia belum diperiksa
  LLM_PROVIDER_SOON_TEXT, // teks penyedia yang belum diperiksa
  MODEL_MAX_LENGTH, // batas panjang nama model
  // Fungsi:
  //   byokUnavailable dengan argumen data : true bila fitur mati DAN belum ada kunci tersimpan (kartu cukup berkata "Belum tersedia")
  //   canSaveLlmKey dengan argumen state : apakah tombol Simpan boleh aktif
  //   describeLlmKeyApiError(err): galat dari API -> kalimat Indonesia (teks mentah server tidak pernah ditampilkan)
  //   describeTestResult(result) : hasil Uji ulang -> { tone, text }
  //   formatKeyDate(iso)         : tanggal ISO -> "23 November 2026" (zona WIB)
  //   isByokUnavailableError(err): galat berarti fitur memang tidak ada di server (404, atau 403 byok_disabled)
  //   llmConsentText(label)      : kalimat persetujuan yang menyebut nama penyedia
  //   llmKeyView(row)            : baris kunci -> "valid", "invalid", atau "none"
  //   llmModelLabel dengan argumen requiresModel: label kolom model, bertuliskan wajib atau opsional
  //   maskLast4(last4)           : "abcd" -> "••••abcd"
  //   precheckLlmKey / precheckLlmModel : pemeriksaan bentuk kunci dan model sebelum dikirim
  //   removeKey / upsertKey      : mengembalikan daftar kunci baru sesudah hapus atau simpan (tanpa mengubah daftar lama)
  //   visibleProviders(providers): penyedia yang ditampilkan, urutan tetap dari registri
  byokUnavailable,
  canSaveLlmKey, // apakah tombol simpan boleh aktif
  describeLlmKeyApiError, // galat API kunci menjadi pesan Indonesia
  describeTestResult, // hasil uji kunci menjadi pemberitahuan
  formatKeyDate, // tanggal pemeriksaan menjadi teks Indonesia
  isByokUnavailableError, // mengenali galat "fitur tidak tersedia" dari server
  llmConsentText, // kalimat persetujuan pemakaian kunci
  llmKeyView, // status tampilan satu kunci (valid, invalid, none)
  llmModelLabel, // label kolom model
  maskLast4, // menutupi kunci hanya menyisakan 4 karakter terakhir
  precheckLlmKey, // pemeriksaan awal kunci sebelum dikirim (format dan panjang)
  precheckLlmModel, // pemeriksaan awal nama model
  removeKey, // membuang satu kunci dari daftar di state
  upsertKey, // menambah atau mengganti satu kunci di state
  visibleProviders, // memilih penyedia yang ditampilkan
  // Tipe (hanya ada saat kompilasi):
  //   LlmKeyRow       = satu kunci tersimpan { provider, last4, status, lastValidatedAt, updatedAt, model }
  //   LlmKeyView      = "valid" | "invalid" | "none"
  //   LlmKeysResponse = jawaban GET /api/llm-keys { enabled, providers, keys }
  //   LlmProvider     = gabungan id penyedia yang diturunkan dari registri (`as const`), mis. openai | anthropic | ...
  //   LlmProviderInfo = data satu penyedia di registri (label, verified, keyUrl, requiresModel, ...)
  //   Notice          = { tone: "ok" | "warn" | "error", text }
  type LlmKeyRow,
  type LlmKeyView, // tipe status tampilan kunci
  type LlmKeysResponse, // tipe jawaban daftar kunci
  type LlmProvider, // tipe nama penyedia
  type LlmProviderInfo, // tipe keterangan satu penyedia
  type Notice, // tipe pemberitahuan { tone, text }
// Akhir impor dari "@/lib/llmKeys".
} from "@/lib/llmKeys";
// automationApi (src/services/automationApi.ts) = klien HTTP ke backend Fastify (mirip kelas Service yang membungkus
// pemanggilan API). Di file ini: getLlmKeys, saveLlmKey, testLlmKey, deleteLlmKey.
import { automationApi } from "@/services/automationApi";

/**
 * Kelas Tailwind untuk kolom isian kunci dan model (Tailwind = CSS "utility class": tiap kelas satu aturan CSS, ditulis
 * langsung di className). Bedanya dengan kolom lain: `font-mono tracking-wider` (huruf monospasi dan renggang supaya kunci
 * mudah dibaca), `disabled:cursor-not-allowed disabled:opacity-60` (tampilan saat kolom nonaktif),
 * `aria-[invalid=true]:border-red-400` (border merah bila aria-invalid="true"). `text-base md:text-sm` = huruf 16px di layar
 * kecil dan 14px mulai breakpoint md (alasan pastinya tidak tercatat; kemungkinan agar iOS tidak memperbesar halaman).
 */
const INPUT_CLASS =
  "mt-1 w-full rounded-lg bg-white border-2 border-black/[10%] px-3 font-mono text-base tracking-wider md:text-sm focus:border-[#0A5BE0]/50 focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/10 aria-[invalid=true]:border-red-400 disabled:cursor-not-allowed disabled:opacity-60"; // kelas Tailwind kolom isian kunci
/** Gaya tombol utama (biru): Simpan dan uji. */
const PRIMARY_BUTTON =
  "inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[#0A5BE0] px-4 text-sm font-semibold text-white transition hover:bg-[#0256d3] disabled:cursor-not-allowed disabled:opacity-60"; // kelas Tailwind tombol utama
/** Gaya tombol sekunder (abu-abu): Coba lagi, Uji ulang, Hapus, Batal. */
const SECONDARY_BUTTON =
  "inline-flex min-h-11 items-center gap-1.5 rounded-lg border-2 border-black/[8%] bg-black/[4%] px-3 text-sm transition hover:bg-black/[7%] disabled:cursor-not-allowed disabled:opacity-60"; // kelas Tailwind tombol sekunder
/** Gaya tombol berbahaya (merah): konfirmasi "Ya, hapus". */
const DANGER_BUTTON =
  "inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-red-600 px-3 text-sm font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"; // kelas Tailwind tombol hapus (merah)

/**
 * Kelas warna lencana status per tampilan kunci. `Record<LlmKeyView, string>` = objek yang kuncinya HARUS persis ketiga nilai
 * LlmKeyView ("valid", "invalid", "none"); bila ada yang terlewat atau berlebih, TypeScript menolak saat kompilasi.
 */
const STATUS_STYLE: Record<LlmKeyView, string> = {
  valid: "border-green-300 bg-green-50 text-green-900", // kunci valid: hijau
  invalid: "border-red-300 bg-red-50 text-red-800", // kunci tidak valid: merah
  none: "border-black/[10%] bg-black/[4%] text-muted-foreground", // belum ada kunci: abu
};

/**
 * Kelas warna catatan hasil per nada. `Notice["tone"]` = tipe indeks: mengambil tipe properti `tone` dari tipe Notice
 * ("ok" | "warn" | "error"), jadi daftar kuncinya selalu sinkron dengan tipe itu.
 */
const NOTICE_STYLE: Record<Notice["tone"], string> = {
  ok: "border-green-300 bg-green-50 text-green-900", // pemberitahuan sukses: hijau
  warn: "border-amber-300 bg-amber-50 text-amber-900", // peringatan: kuning
  error: "border-red-100 bg-red-50 text-red-700", // galat: merah
};

/*
 * CATATAN TAMBAHAN untuk LlmKeysCard (JSDoc aslinya tetap di bawah).
 *
 * Tujuan: kartu induk. Memuat daftar kunci dari backend lalu memilih satu dari EMPAT keadaan tampilan (urutan penting):
 *   1. loadError terisi  -> pesan galat merah + tombol "Coba lagi" (memanggil load lagi)
 *   2. data === null     -> "Memuat kunci..." (spinner)
 *   3. byokUnavailable   -> keadaan "Belum tersedia" (fitur mati dan belum ada kunci)
 *   4. selain itu        -> tampilan normal: catatan, lalu daftar penyedia di dalam <details>
 * Parameter: tidak ada (tanpa props). Nilai kembali: elemen JSX.
 * Efek samping: satu GET /api/llm-keys saat tampil pertama kali dan setiap "Coba lagi". Simpan/uji/hapus terjadi di ProviderRow.
 * Kalau diubah:
 *   - Mengganti `useEffect(..., [])` dengan tanpa array dependensi: GET diulang di setiap render, dan setData memicu render
 *     lagi (perulangan tanpa henti).
 *   - Menghapus cabang isByokUnavailableError: bila fitur tidak ada di server (404), pengguna melihat galat merah "Daftar kunci
 *     belum bisa dimuat" alih-alih "Belum tersedia".
 */
/**
 * Kunci API LLM milik pengguna sendiri (BYOK), satu baris per penyedia dari registri di lib/llmKeys.ts.
 * Kunci hanya hidup di kolom isian: dikosongkan begitu tombol ditekan, apa pun hasilnya, dan tidak masuk
 * penyimpanan browser, alamat halaman, catatan, atau teks pemberitahuan. Server hanya menjawab dengan 4
 * karakter terakhir. Setiap penyimpanan butuh centang persetujuan baru (data CV dan profil dikirim ke
 * penyedia pilihan, tagihan ditanggung pengguna). Penyedia yang belum diperiksa tampil mati ("Segera hadir").
 * Penyedia tanpa model bawaan (requiresModel di registri) mewajibkan nama model sebelum Simpan aktif.
 */
// KONSEP BYOK (bring your own key): pengguna boleh memakai kunci API LLM miliknya sendiri. Komponen ini memuat daftar kunci dari backend (GET /api/llm-keys), lalu per penyedia menyimpan (PUT), menguji ulang (POST .../test), dan menghapus (DELETE). Nilai kunci hanya dikirim sekali; browser menerima kembali hanya 4 karakter terakhir, model, dan status pemeriksaan.
// Contoh: pengguna menempel kunci penyedia, mencentang persetujuan, menekan "Simpan dan uji". Backend memeriksa kunci ke penyedia lalu menjawab baris { provider, last4, model, status valid }. Bila gagal: format salah dicegah di browser (precheck); kunci ditolak penyedia = pesan galat merah dan kunci tidak tersimpan; fitur dimatikan server = kartu menampilkan keadaan "belum tersedia".
// Kalau diubah: bila setValue("") dipindah ke setelah await, kunci tetap tertinggal di state React lebih lama; bila persetujuan (consent) tidak lagi diwajibkan, kunci dipakai tanpa izin pengguna.
export default function LlmKeysCard() {
  // useState: `const [nilai, setNilai] = useState(awal)` (destructuring array). Memanggil setter memicu render ulang.
  //   data      = jawaban server (LlmKeysResponse), null selama belum termuat. `useState<LlmKeysResponse | null>` = tipe
  //               gabungan (union): bisa objek jawaban atau null.
  //   loadError = teks galat muat (string kosong = tidak ada galat)
  const [data, setData] = useState<LlmKeysResponse | null>(null);
  const [loadError, setLoadError] = useState(""); // pesan galat pemuatan ("" = tidak ada)

  // load: mengambil daftar kunci. Langkah: (1) kosongkan galat; (2) set data ke null (kembali ke tampilan "Memuat"); (3) panggil
  // API. `.then(setData)` meneruskan fungsi setData langsung sebagai callback (sama dengan `.then((res) => setData(res))`).
  // `.catch(...)`: bila galat berarti fitur memang tidak ada di server (isByokUnavailableError), data diisi keadaan "mati dan
  // kosong" { enabled: false, providers: [], keys: [] } sehingga kartu menampilkan "Belum tersedia"; selain itu muncul
  // pesan galat dengan tombol Coba lagi.
  const load = () => {
    setLoadError(""); // hapus galat lama
    setData(null); // kosongkan data supaya tampil keadaan memuat
    // Rantai Promise: getLlmKeys() lalu setData, atau catch bila gagal. Cara lain yang hasilnya sama: async/await dengan try/catch di dalam fungsi, atau useQuery dari TanStack Query (cache dan refetch otomatis). Kalau diubah: bila .catch dihapus, galat jaringan menjadi unhandled rejection dan kartu tertahan di "Memuat kunci...".
    automationApi
      .getLlmKeys()
      // Sukses: simpan data ke state.
      .then(setData)
      // Gagal: tangani galat.
      .catch((err) => {
        // Cabang galat. Nilai { enabled: false, providers: [], keys: [] } bertipe LlmKeysResponse dan memicu byokUnavailable di bawah.
        // Fitur tidak ada di server: keadaan "Belum tersedia", bukan galat merah. Gangguan sungguhan tetap bisa dicoba lagi.
        if (isByokUnavailableError(err)) setData({ enabled: false, providers: [], keys: [] }); // server menjawab "fitur tidak tersedia": tampilkan keadaan tidak tersedia, bukan galat
        else setLoadError(LLM_KEYS_LOAD_ERROR_TEXT); // galat lain: tampilkan pesan galat dengan tombol coba lagi
      });
  };
  // useEffect(() => { load(); }, []): jalankan load sekali sesudah kartu tampil pertama kali (array dependensi kosong).
  // Badan efek sengaja memakai kurung kurawal `{ load(); }` supaya TIDAK mengembalikan nilai: fungsi yang dikembalikan sebuah
  // efek dianggap fungsi pembersih, dan Promise tidak boleh dikembalikan dari efek. `load` tidak dimasukkan ke array
  // dependensi karena didefinisikan ulang di setiap render; itulah alasan komentar pengecualian lint yang ada di bawah.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, []); // memuat sekali saat kartu muncul; [] = tanpa dependency

  // Return dini (early return). Semua hook di atas sudah dipanggil sebelum `return` mana pun, memenuhi aturan hook (urutan
  // pemanggilan hook harus sama di setiap render). `role="alert"` pada elemen = pembaca layar langsung membacakannya.
  if (loadError) {
    return ( // galat pemuatan: kembalikan pesan dan tombol coba lagi
      // Wadah (pesan galat atau peringatan (role alert); kelas Tailwind).
      <div role="alert" className="mt-4 flex flex-wrap items-center gap-3 text-sm text-red-700">
        {/* Pesan galat dengan ikon. */}
        <span className="inline-flex items-center gap-1.5"><AlertCircle className="h-4 w-4" aria-hidden="true" /> {loadError}</span>
        {/* Tombol Coba lagi memanggil load. */}
        <button type="button" onClick={load} className={SECONDARY_BUTTON}>Coba lagi</button>
      </div>
    );
  }
  // Keadaan memuat. `role="status"` = pembaca layar mengumumkan teksnya tanpa memindahkan fokus; ikon Loader2 diberi
  // `animate-spin` agar berputar. Sesudah baris ini TypeScript tahu `data` bukan null (type narrowing).
  if (data === null) {
    return ( // data belum ada: kembalikan keadaan memuat
      // Paragraf (pesan status (role status); kelas Tailwind).
      <p role="status" className="mt-4 inline-flex items-center gap-2 text-sm text-muted-foreground">
        {/* Spinner dan teks memuat. */}
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Memuat kunci...
      </p>
    );
  }

  // Fitur mati dan belum ada kunci: tidak ada yang bisa dilakukan, jadi cukup "Belum tersedia". `data-testid` adalah penanda
  // untuk tes otomatis (tidak tampil).
  if (byokUnavailable(data)) {
    return ( // fitur tidak tersedia: kembalikan kotak informasi
      // Wadah (pesan status (role status); penanda tes llm-keys-unavailable; kelas Tailwind).
      <div role="status" data-testid="llm-keys-unavailable" className="mt-4 rounded-xl border border-black/[8%] bg-[#F7F6F2] p-3.5">
        {/* Judul keadaan tidak tersedia. */}
        <p className="text-xs font-semibold text-[#16150F]">{LLM_KEYS_UNAVAILABLE_TITLE}</p>
        {/* Penjelasan. */}
        <p className="mt-1 text-xs text-muted-foreground">{LLM_KEYS_UNAVAILABLE_TEXT}</p>
      </div>
    );
  }

  // Destructuring objek: mengambil properti `enabled` dan `keys` dari `data` ke dua variabel.
  const { enabled, keys } = data;
  // setKeys(update): mengganti hanya bagian `keys` dari data. `setData((d) => ...)` memakai bentuk fungsi: React memberi nilai
  // TERBARU sebagai `d`. `{ ...d, keys: update(d.keys) }` = spread: salin semua properti d lalu timpa `keys`. Dipakai
  // oleh onSaved dan onRemoved di baris penyedia.
  // Pembaruan fungsional: permintaan penyedia lain bisa selesai belakangan, daftar tidak boleh ditimpa data lama.
  const setKeys = (update: (current: LlmKeyRow[]) => LlmKeyRow[]) => // pengubah daftar kunci di state: menerima fungsi dari daftar lama ke daftar baru
    setData((d) => (d ? { ...d, keys: update(d.keys) } : d)); // salin data dan ganti daftar kunci; bila data null tetap null

  // Struktur JSX (JSX = HTML di dalam JavaScript; `{ekspresi}` menyisipkan nilai JavaScript; `kondisi && <elemen/>` = tampil bila
  // kondisi true, padanan @if; `.map` = perulangan, padanan @foreach, dan butuh atribut `key` unik):
  //   <div>
  //     bila !enabled: kotak kuning peringatan "belum tersedia" (+ kalimat "Kunci yang sudah tersimpan tetap bisa dihapus." bila
  //                    masih ada kunci tersimpan)
  //     dua catatan tetap: LLM_KEYS_STORAGE_NOTE dan LLM_KEYS_QUOTA_NOTE
  //     <details open={keys.length > 0}> = elemen HTML bawaan yang bisa dilipat; atribut `open` membuatnya terbuka sejak awal
  //        bila sudah ada kunci tersimpan. <summary> berisi judul dan jumlah penyedia.
  //        <ul> berisi satu <ProviderRow> per penyedia dari visibleProviders(data.providers):
  //           info = data registri penyedia
  //           row  = kunci tersimpan milik penyedia itu: `keys.find(...) ?? null` (find mengembalikan undefined bila tak ada;
  //                  `?? null` mengubahnya menjadi null)
  //           enabled = apakah fitur aktif di server
  //           onSaved / onRemoved = callback yang memperbarui daftar kunci di induk lewat setKeys, upsertKey, removeKey
  return (
    // Wadah (kelas Tailwind).
    <div className="mt-4">
      {/* Peringatan bila fitur dimatikan server, dengan catatan bahwa kunci tersimpan masih bisa dihapus. */}
      {!enabled && (
        // Paragraf (pesan status (role status); kelas Tailwind).
        <p role="status" className="mb-3 flex items-start gap-1.5 rounded-xl border-2 border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-semibold text-amber-900">
          {/* Ikon info. */}
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {/* Pesan fitur dimatikan dan catatan hapus. */}
          <span>{LLM_KEYS_DISABLED_TEXT}{keys.length > 0 && LLM_KEYS_DISABLED_DELETE_TEXT}</span>
        </p>
      )}
      {/* Dua catatan tetap di atas daftar penyedia. */}
      <div className="space-y-1 text-xs leading-relaxed text-muted-foreground">
        {/* Catatan penyimpanan kunci. */}
        <p>{LLM_KEYS_STORAGE_NOTE}</p>
        {/* Catatan kuota. */}
        <p>{LLM_KEYS_QUOTA_NOTE}</p>
      </div>
      {/* Bagian yang bisa dilipat; terbuka otomatis bila sudah ada kunci tersimpan. */}
      <details open={keys.length > 0} className="mt-3 rounded-xl border border-black/[8%] bg-[#F7F6F2]/60 px-3 py-2">
        {/* Judul lipatan dengan jumlah penyedia. */}
        <summary className="cursor-pointer min-h-11 flex items-center text-xs font-semibold text-[#16150F]">
          {/* Teks tombol: kelola penyedia dan kunci beserta jumlah penyedia. */}
          Kelola penyedia &amp; kunci API ({visibleProviders(data.providers).length} penyedia)
        </summary>
        {/* Daftar penyedia. */}
        <ul className="mt-2 space-y-2">
          {/* Satu ProviderRow per penyedia; row = kunci tersimpan untuk penyedia ini (atau null); onSaved dan onRemoved memperbarui daftar di state induk. */}
          {visibleProviders(data.providers).map((info) => (
            // Komponen ProviderRow.
            <ProviderRow
              // key unik penanda elemen daftar untuk React.
              key={info.id}
              // Info penyedia (nama, URL kunci, dan lain-lain).
              info={info}
              // Baris kunci tersimpan untuk penyedia ini, atau null.
              row={keys.find((k) => k.provider === info.id) ?? null}
              // Apakah fitur BYOK aktif.
              enabled={enabled}
              // Saat tersimpan: ganti atau tambah baris di daftar induk.
              onSaved={(saved) => setKeys((current) => upsertKey(current, saved))}
              // Saat dihapus: buang baris penyedia ini dari daftar induk.
              onRemoved={() => setKeys((current) => removeKey(current, info.id))}
            />
          ))}
        </ul>
      </details>
    </div>
  );
}

/**
 * Aksi yang sedang berjalan pada satu baris penyedia. Tipe union literal: `null` (tidak ada), "save", "test", atau "delete".
 * Dipakai agar hanya satu aksi berjalan sekaligus dan tombol yang relevan menampilkan spinner.
 */
type Busy = null | "save" | "test" | "delete";

/**
 * Lencana status kunci ("Tersimpan dan valid", "Tidak valid", "Belum ada"). Parameter: view (LlmKeyView). Nilai kembali: <span>.
 * `const Icon = ... ? CheckCircle2 : ... ? AlertCircle : MinusCircle;` memilih komponen ikon menurut status (ternary
 * bersarang); karena disimpan di variabel berawalan huruf besar, bisa dipakai sebagai tag JSX `<Icon />`.
 */
function StatusBadge({ view }: { view: LlmKeyView }) {
  const Icon = view === "valid" ? CheckCircle2 : view === "invalid" ? AlertCircle : MinusCircle; // ikon sesuai status: centang, peringatan, atau tanda kurang
  return ( // kembalikan lencana status
    // Teks sebaris (kelas Tailwind).
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold ${STATUS_STYLE[view]}`}>
      {/* Ikon dan label status. */}
      <Icon className="h-3.5 w-3.5" aria-hidden="true" /> {LLM_KEY_STATUS_LABEL[view]}
    </span>
  );
}

/**
 * Lencana "Segera hadir" untuk penyedia yang belum diperiksa (verified: false di registri) dan belum punya kunci tersimpan.
 */
function SoonBadge() {
  return ( // kembalikan lencana "segera hadir"
    // Teks sebaris (kelas Tailwind).
    <span className="rounded-full bg-black/[8%] px-2.5 py-1 text-xs font-medium">{LLM_PROVIDER_SOON_LABEL}</span>
  );
}

/**
 * Satu baris penyedia: status kunci, isian kunci API, isian model, kotak persetujuan, dan tombol Simpan dan uji, Uji ulang,
 * Hapus (dengan konfirmasi).
 * Props: info = data registri penyedia; row = kunci tersimpan atau null; enabled = fitur aktif di server;
 * onSaved(row) dan onRemoved() = callback ke induk untuk memperbarui daftar.
 * Nilai kembali: <li>. Efek samping: lewat tiga fungsi di bawah (submit, retest, remove) yang memanggil API dan mengubah state.
 * Sintaks: parameternya objek yang di-destructure dengan tipe ditulis inline.
 * Kalau diubah:
 *   - Menghapus `if (working || !canSave) return;` di submit: klik ganda atau Enter pada formulir yang belum lengkap tetap
 *     mengirim permintaan.
 *   - Menghapus setValue("") di submit: kunci tetap tampil di kolom setelah dikirim.
 */
function ProviderRow({
  info, // keterangan penyedia (nama, apakah sudah diperiksa, tautan kunci)
  row, // kunci tersimpan untuk penyedia ini (null bila belum)
  enabled, // true bila fitur kunci sendiri aktif di server
  onSaved, // callback sesudah kunci tersimpan atau diuji
  onRemoved, // callback sesudah kunci dihapus
// Penutup destruktur parameter; lanjut ke tipe props.
}: {
  info: LlmProviderInfo; // tipe keterangan penyedia
  row: LlmKeyRow | null; // tipe baris kunci
  enabled: boolean; // tipe penanda fitur aktif
  onSaved: (row: LlmKeyRow) => void; // tipe callback simpan
  onRemoved: () => void; // tipe callback hapus
// Penutup tipe props dan awal isi fungsi.
}) {
  // useId() membuat awalan id unik untuk baris ini (daftar penyedia ada banyak, jadi id tetap akan kembar). Dipakai untuk
  // htmlFor/id label-kolom dan aria-describedby, supaya pembaca layar menyambungkan label, kolom, dan petunjuk.
  const uid = useId();
  const inputId = `${uid}-key`; // id kolom kunci
  const hintId = `${uid}-hint`; // id petunjuk kolom kunci
  const modelId = `${uid}-model`; // id kolom model
  const modelHintId = `${uid}-model-hint`; // id petunjuk model
  // State baris (semua useState; setter memicu render ulang):
  //   value      = isi kolom kunci API (string; selalu dikosongkan saat submit)
  //   model      = isi kolom model; awalnya model tersimpan (`row?.model ?? ""`: `?.` = bila row null hasilnya undefined,
  //                `??` = bila kiri null/undefined pakai string kosong). Nilai awal hanya dipakai pada render pertama.
  //   consent    = kotak persetujuan
  //   busy       = aksi berjalan (lihat tipe Busy)
  //   notice     = catatan hasil di bawah baris, atau null
  //   confirming = true bila sedang menampilkan konfirmasi "Hapus kunci ...?"
  const [value, setValue] = useState("");
  const [model, setModel] = useState(row?.model ?? ""); // nama model yang diketik, diawali nilai tersimpan
  const [consent, setConsent] = useState(false); // centang persetujuan pemakaian kunci
  const [busy, setBusy] = useState<Busy>(null); // aksi yang sedang berjalan (save, test, delete) atau null
  const [notice, setNotice] = useState<Notice | null>(null); // pemberitahuan hasil terakhir
  const [confirming, setConfirming] = useState(false); // true bila kotak konfirmasi hapus tampil
  // Anotasi tipe: id penyedia dipersempit menjadi LlmProvider (gabungan literal id yang dikenal) supaya fungsi API menolak id
  // sembarang saat kompilasi.
  const provider: LlmProvider = info.id;
  // Nilai turunan yang dihitung ulang di setiap render (bukan state):
  //   usable       = fitur aktif DAN penyedia sudah diperiksa (verified)
  //   view         = status tampilan dari baris tersimpan
  //   validatedOn  = tanggal pemeriksaan terakhir ("" bila tidak ada)
  //   working      = ada aksi berjalan (busy bukan null)
  //   showForm     = formulir ditampilkan bila penyedia diperiksa ATAU sudah ada kunci tersimpan (agar kunci lama tetap bisa dihapus)
  //   requiresModel= penyedia tanpa model bawaan, jadi pengguna wajib mengisi nama model
  // Kunci baru hanya bisa disimpan bila fitur aktif dan penyedianya sudah diperiksa (verified di registri).
  const usable = enabled && info.verified;
  const view = llmKeyView(row); // status tampilan kunci
  const validatedOn = row ? formatKeyDate(row.lastValidatedAt) : ""; // tanggal pemeriksaan terakhir
  const working = busy !== null; // true bila ada aksi berjalan (semua tombol mati)
  const showForm = info.verified || row !== null; // tampilkan form bila penyedia sudah diperiksa atau sudah ada kunci
  const requiresModel = info.requiresModel === true; // true bila penyedia mewajibkan nama model
  // Gerbang tombol Simpan: penyedia aktif, persetujuan dicentang, kunci terisi, dan model sah bila wajib.
  const canSave = canSaveLlmKey({ usable, consent, key: value, requiresModel, model });

  /**
   * Menyimpan dan menguji kunci. Dipanggil saat formulir dikirim (tombol Simpan dan uji atau Enter).
   * Parameter: e = event submit (FormEvent). Nilai kembali: Promise<void>.
   * Langkah:
   *   1. e.preventDefault(): mencegah browser mengirim form bawaan (yang memuat ulang halaman).
   *   2. Keluar bila ada aksi berjalan atau canSave false.
   *   3. Ambil kunci ke variabel lokal `typed`, lalu KOSONGKAN kolom kunci dan centang sekarang juga, sebelum ada permintaan.
   *   4. precheckLlmKey: bentuk kunci (20 sampai 300 karakter, huruf/angka/_-., awalan penyedia lain ditolak). Gagal: catatan merah.
   *   5. precheckLlmModel: bentuk model, dan wajib bila requiresModel. Gagal: catatan merah.
   *   6. setBusy("save"); automationApi.saveLlmKey -> PUT /api/llm-keys/:provider dengan { apiKey, consent: true, model }.
   *      Backend memeriksa kunci ke penyedia; bila ditolak, tidak disimpan.
   *   7. Berhasil: onSaved(saved) memperbarui daftar di induk, model diisi dari jawaban, catatan hijau "Kunci tersimpan dan valid.".
   *      Gagal: catatan merah dari describeLlmKeyApiError. Finally: setBusy(null).
   * Kalau diubah: bila setValue("") dipindah ke dalam blok sukses, kunci tertinggal di kolom saat gagal (dan sempat terlihat di
   * state sepanjang permintaan).
   */
  async function submit(e: FormEvent) {
    e.preventDefault(); // cegah reload halaman
    if (working || !canSave) return; // cegah kirim ganda atau simpan tanpa syarat lengkap
    // Perhatikan: dua `return` dini sesudah pengosongan (precheck gagal) membuat pengguna harus menempel ulang kunci. Itu disengaja
    // menurut komentar di bawah (kunci hanya dipegang variabel lokal ini).
    // Kolom kunci dan centang dikosongkan sekarang juga, sebelum ada permintaan dan apa pun hasilnya. Kunci
    // hanya dipegang variabel lokal ini sampai permintaan selesai. Persetujuan berlaku untuk satu penyimpanan.
    const typed = value;
    setValue(""); // kosongkan kolom kunci di layar segera (kunci tidak disimpan di state setelah dikirim)
    setConsent(false); // reset centang persetujuan supaya tiap penyimpanan butuh persetujuan baru
    setNotice(null); // hapus pemberitahuan lama
    setConfirming(false); // tutup konfirmasi hapus
    const check = precheckLlmKey(provider, typed); // pemeriksaan awal kunci (format dan panjang) sebelum menghubungi server
    if (!check.ok) { // kunci tidak lolos
      setNotice({ tone: "error", text: check.message }); // tampilkan alasan
      return; // berhenti tanpa memanggil server
    }
    const modelCheck = precheckLlmModel(model, { required: requiresModel }); // pemeriksaan nama model (wajib bila penyedia mewajibkan)
    if (!modelCheck.ok) { // model tidak lolos
      setNotice({ tone: "error", text: modelCheck.message }); // tampilkan alasan
      return; // berhenti
    }
    setBusy("save"); // tandai sedang menyimpan
    try { // penyimpanan bisa gagal
      // `await` menunggu hasil permintaan jaringan tanpa memblokir layar. `check.key` sudah dirapikan (trim) oleh precheckLlmKey;
      // `check` dan `modelCheck` sudah dipastikan `ok` oleh `if` di atas, sehingga TypeScript mengizinkan membaca `.key` dan `.model`
      // (type narrowing pada tipe gabungan { ok: true; ... } | { ok: false; ... }).
      const saved = await automationApi.saveLlmKey(provider, check.key, { consent: true, model: modelCheck.model });
      onSaved(saved); // perbarui daftar di induk
      setModel(saved.model ?? ""); // isi kolom model dengan nilai tersimpan
      setNotice({ tone: "ok", text: "Kunci tersimpan dan valid." }); // beri tahu pengguna
    // Gagal menyimpan.
    } catch (err) {
      setNotice({ tone: "error", text: describeLlmKeyApiError(err) }); // tampilkan pesan Indonesia dari galat API
    // Selalu dijalankan.
    } finally {
      setBusy(null); // selalu jalan: lepas penanda sibuk
    }
  }

  /**
   * Uji ulang kunci tersimpan. Dipanggil tombol "Uji ulang". Langkah: keluar bila sibuk atau penyedia tidak bisa dipakai;
   * setBusy("test"); automationApi.testLlmKey -> POST /api/llm-keys/:provider/test; bila jawaban memuat baris kunci terbaru,
   * onSaved memperbarui status/tanggal di daftar; catatan hasil dari describeTestResult (valid, invalid, atau penyedia tak
   * terjangkau). Kasus galat: catatan merah. Efek samping: satu permintaan jaringan; backend menghubungi penyedia.
   */
  async function retest() {
    if (working || !usable) return; // cegah klik ganda atau uji tanpa fitur aktif
    setBusy("test"); // tandai sedang menguji
    setNotice(null); // hapus pemberitahuan lama
    setConfirming(false); // tutup konfirmasi hapus
    try { // uji bisa gagal
      // Panggil API uji kunci untuk penyedia ini.
      const res = await automationApi.testLlmKey(provider);
      if (res.key) onSaved(res.key); // perbarui baris kunci bila server mengembalikannya
      setNotice(describeTestResult(res.result)); // tampilkan hasil uji
    // Gagal menguji.
    } catch (err) {
      setNotice({ tone: "error", text: describeLlmKeyApiError(err) }); // tampilkan pesan galat
    // Selalu dijalankan.
    } finally {
      setBusy(null); // selalu jalan: lepas penanda sibuk
    }
  }

  /**
   * Menghapus kunci tersimpan. Dipanggil tombol "Ya, hapus" setelah konfirmasi. Langkah: setBusy("delete");
   * automationApi.deleteLlmKey -> DELETE /api/llm-keys/:provider; onRemoved() menghapus baris dari daftar induk; kolom model
   * dikosongkan; konfirmasi ditutup; catatan hijau "Kunci dihapus.". Bila gagal, catatan merah dan konfirmasi tetap tampil
   * (setConfirming(false) hanya di jalur sukses). Penghapusan tetap jalan walau fiturnya dimatikan di server.
   */
  async function remove() {
    if (working) return; // cegah klik ganda
    setBusy("delete"); // tandai sedang menghapus
    setNotice(null); // hapus pemberitahuan lama
    try { // hapus bisa gagal
      // Panggil API hapus kunci untuk penyedia ini.
      await automationApi.deleteLlmKey(provider);
      onRemoved(); // beri tahu induk agar kunci dibuang dari daftar
      setModel(""); // kosongkan kolom model
      setConfirming(false); // tutup konfirmasi
      setNotice({ tone: "ok", text: "Kunci dihapus." }); // beri tahu pengguna
    // Gagal menghapus.
    } catch (err) {
      setNotice({ tone: "error", text: describeLlmKeyApiError(err) }); // tampilkan pesan galat
    // Selalu dijalankan.
    } finally {
      setBusy(null); // selalu jalan: lepas penanda sibuk
    }
  }

  // Struktur JSX ProviderRow (dari atas ke bawah):
  //   <li> (diberi opacity-70 bila penyedia belum diperiksa)
  //     baris judul: <h3> ikon + nama penyedia; di kanan `info.verified || row ? <StatusBadge/> : <SoonBadge/>` (ternary)
  //     bila ada `row`: "Kunci ••••abcd, terakhir diperiksa <tanggal>, model <nama>" (maskLast4 membuang selain 4 karakter terakhir)
  //     bila !showForm: teks "Penyedia ini belum tersedia"
  //     bila showForm: <form onSubmit={submit} noValidate> (noValidate mematikan validasi bawaan browser)
  //        bila info.verified: label + kolom isian kunci bertipe password, tautan "Dapatkan kunci di ..." (bila keyUrl ada, target
  //           _blank dengan rel="noopener noreferrer" agar tab baru tidak bisa mengendalikan tab asal), label + isian model +
  //           petunjuk, dan kotak persetujuan dengan llmConsentText(info.label)
  //        baris tombol: `confirming ? (konfirmasi hapus: "Hapus kunci X?" + Ya, hapus + Batal) :
  //           (Simpan dan uji [bila verified] + bila ada row: Uji ulang [bila verified] + Hapus)`
  //     bila ada `notice`: <p> berwarna menurut tone; role="alert" untuk error, role="status" untuk lainnya
  // Atribut isian kunci yang perlu dipahami: tipe password (teks disamarkan), autoComplete="new-password" serta
  // data-1p-ignore dan data-lpignore (petunjuk bagi pengelola kata sandi 1Password dan LastPass agar tidak menawarkan
  // menyimpan atau mengisi kolom ini), autoCorrect/autoCapitalize/spellCheck dimatikan agar kunci tidak diubah keyboard.
  // Atribut `disabled` pada kolom mematikannya saat sibuk atau penyedia tidak bisa dipakai.
  // `aria-label` pada tombol Hapus memberi nama yang lebih spesifik untuk pembaca layar daripada tulisan "Hapus".
  return (
    <li className={`rounded-xl border-2 border-black/[8%] bg-white px-3 py-3 ${info.verified ? "" : "opacity-70"}`}>
      {/* Baris judul penyedia dan lencana status. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Nama penyedia dengan ikon kunci. */}
        <h3 className="inline-flex items-center gap-2 text-sm font-semibold">
          {/* Ikon kunci dan nama penyedia. */}
          <KeyRound className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" /> {info.label}
        </h3>
        {/* Lencana status atau "segera hadir". */}
        {info.verified || row ? <StatusBadge view={view} /> : <SoonBadge />}
      </div>
      {/* Ringkasan kunci tersimpan, hanya bila ada. */}
      {row && (
        // Paragraf (kelas Tailwind).
        <p className="mt-1 text-xs text-muted-foreground">
          {/* Teks kunci tersamar: hanya 4 karakter terakhir. */}
          Kunci <span className="font-mono">{maskLast4(row.last4)}</span>
          {/* Tambahkan tanggal terakhir diperiksa bila ada. */}
          {validatedOn && <>, terakhir diperiksa {validatedOn}</>}
          {/* Tambahkan nama model bila ada. */}
          {row.model && <>, model <span className="font-mono">{row.model}</span></>}
        </p>
      )}
      {/* Keterangan penyedia belum aktif, hanya bila form tidak tampil. */}
      {!showForm && <p className="mt-1 text-xs text-muted-foreground">{LLM_PROVIDER_SOON_TEXT}</p>}

      {/* Form kunci, hanya untuk penyedia yang sudah diperiksa atau yang sudah punya kunci. */}
      {showForm && (
        // Komponen form (kelas Tailwind).
        <form onSubmit={submit} noValidate className="mt-2">
          {/* Kolom kunci API, hanya untuk penyedia yang sudah diperiksa. */}
          {info.verified && (
            // Fragment: pembungkus tanpa elemen HTML.
            <>
              {/* Label kolom kunci. */}
              <label htmlFor={inputId} className="block text-xs font-semibold leading-snug">
                {/* Label kolom: ganti kunci atau kunci baru, beserta nama penyedia. */}
                {row ? "Ganti kunci API" : "Kunci API"} {info.label}
              </label>
              {/* Input kunci: type password agar tidak terbaca di layar; autoComplete new-password dan atribut pengelola kata sandi mencegah kunci tersimpan oleh browser; controlled input (value dari state value). */}
              <input
                // ID elemen (dipakai label atau aria).
                id={inputId}
                // Jenis input: password.
                type="password"
                autoComplete="new-password"
                // Matikan koreksi otomatis.
                autoCorrect="off"
                // Tanpa huruf kapital otomatis.
                autoCapitalize="none"
                // Matikan pemeriksa ejaan (kunci rahasia).
                spellCheck={false}
                // Perintah agar 1Password mengabaikan kolom ini.
                data-1p-ignore="true"
                // Perintah agar LastPass mengabaikan kolom ini.
                data-lpignore="true"
                // Nilai terkendali dari state: value.
                value={value}
                // Mati bila: working || !usable.
                disabled={working || !usable}
                // Atribut aksesibilitas untuk pembaca layar.
                aria-describedby={info.keyUrl ? hintId : undefined}
                // Teks petunjuk saat kosong.
                placeholder={usable ? "Tempel kunci API di sini" : "Belum aktif"}
                // Saat isian berubah:
                onChange={(e) => {
                  // Simpan nilai ke state.
                  setValue(e.target.value);
                  // Hapus pesan galat lama.
                  if (notice?.tone === "error") setNotice(null);
                }}
                // Kelas tampilan (Tailwind CSS).
                className={`${INPUT_CLASS} min-h-11`}
              />
              {/* Tautan untuk mendapatkan kunci, hanya bila penyedia punya alamat. */}
              {info.keyUrl && (
                // Paragraf (kelas Tailwind).
                <p id={hintId} className="mt-1 text-xs text-muted-foreground">
                  {/* Tautan ke halaman kunci penyedia (target _blank, rel noopener noreferrer). */}
                  <a
                    // Tujuan tautan: info.keyUrl.
                    href={info.keyUrl}
                    // Buka di tab baru.
                    // Keamanan tautan keluar (tanpa akses ke jendela asal).
                    target="_blank"
                    rel="noopener noreferrer"
                    // Kelas tampilan (Tailwind CSS).
                    className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-foreground"
                  >
                    {/* Teks tautan untuk mendapatkan kunci di situs penyedia. */}
                    Dapatkan kunci di {info.keyUrlLabel} <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    {/* Teks sebaris (kelas Tailwind). */}
                    <span className="sr-only">(buka di tab baru)</span>
                  </a>
                </p>
              )}

              {/* Label kolom model. */}
              <label htmlFor={modelId} className="mt-3 block text-xs font-semibold leading-snug">{llmModelLabel(requiresModel)}</label>
              {/* Input nama model; maxLength sama dengan batas validasi. */}
              <input
                // ID elemen (dipakai label atau aria).
                id={modelId}
                // Jenis input: text.
                type="text"
                // Matikan pengisian otomatis.
                autoComplete="off"
                // Matikan koreksi otomatis.
                autoCorrect="off"
                // Tanpa huruf kapital otomatis.
                autoCapitalize="none"
                // Matikan pemeriksa ejaan.
                spellCheck={false}
                // Batas atribut input.
                maxLength={MODEL_MAX_LENGTH}
                // Nilai terkendali dari state: model.
                value={model}
                // Mati bila: working || !usable.
                disabled={working || !usable}
                // Atribut aksesibilitas untuk pembaca layar.
                aria-describedby={modelHintId}
                // Atribut aksesibilitas untuk pembaca layar.
                aria-required={requiresModel}
                // Teks petunjuk saat kosong.
                placeholder="Nama model"
                // Saat isian model berubah:
                onChange={(e) => {
                  // Simpan model ke state.
                  setModel(e.target.value);
                  // Hapus pesan galat lama.
                  if (notice?.tone === "error") setNotice(null);
                }}
                // Kelas tampilan (Tailwind CSS).
                className={`${INPUT_CLASS} min-h-11`}
              />
              {/* Petunjuk model. */}
              <p id={modelHintId} className="mt-1 text-xs text-muted-foreground">
                {/* Teks petunjuk sesuai apakah model wajib. */}
                {requiresModel ? LLM_MODEL_REQUIRED_HINT : LLM_MODEL_HINT}
              </p>

              {/* Label centang persetujuan; seluruh baris bisa diklik. */}
              <label htmlFor={`${uid}-consent`} className="mt-3 flex min-h-11 cursor-pointer items-start gap-2 text-xs leading-relaxed">
                {/* Checkbox persetujuan; tanpa centang tombol simpan tetap mati (canSave). */}
                <input
                  // ID elemen (dipakai label atau aria).
                  id={`${uid}-consent`}
                  // Jenis input: checkbox.
                  type="checkbox"
                  checked={consent}
                  // Mati bila: working || !usable.
                  disabled={working || !usable}
                  onChange={(e) => setConsent(e.target.checked)}
                  // Kelas tampilan (Tailwind CSS).
                  className="mt-0.5 h-5 w-5 shrink-0 accent-[#0A5BE0] disabled:cursor-not-allowed"
                />
                {/* Teks persetujuan. */}
                <span>{llmConsentText(info.label)}</span>
              </label>
            </>
          )}

          {/* Baris tombol aksi. */}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {/* Bila confirming tampil konfirmasi hapus; selain itu tombol Simpan, Uji ulang, Hapus. */}
            {confirming ? (
              // Fragment: pembungkus tanpa elemen HTML.
              <>
                {/* Pertanyaan konfirmasi hapus. */}
                <span className="text-xs">Hapus kunci {info.label}?</span>
                {/* Tombol Ya, hapus: remove menghapus kunci di server. */}
                <button type="button" onClick={remove} disabled={working} aria-busy={busy === "delete"} className={DANGER_BUTTON}>
                  {busy === "delete" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Ya, hapus
                </button>
                {/* Tombol Batal: menutup konfirmasi. */}
                <button type="button" onClick={() => setConfirming(false)} disabled={working} className={SECONDARY_BUTTON}>Batal</button>
              </>
            // Cabang kalau kondisi di atas salah.
            ) : (
              // Fragment: pembungkus tanpa elemen HTML.
              <>
                {/* Tombol Simpan dan uji, hanya untuk penyedia yang sudah diperiksa. */}
                {info.verified && (
                  // Tombol.
                  <button
                    // Jenis input: submit.
                    type="submit"
                    // Mati bila: working || !canSave.
                    disabled={working || !canSave}
                    // Atribut aksesibilitas untuk pembaca layar.
                    aria-busy={busy === "save"}
                    // Kelas tampilan (Tailwind CSS).
                    className={PRIMARY_BUTTON}
                  >
                    {/* Spinner saat menyimpan. */}
                    {busy === "save" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    {/* Teks tombol sesuai keadaan. */}
                    {busy === "save" ? "Menyimpan..." : "Simpan dan uji"}
                  </button>
                )}
                {/* Tombol Uji ulang dan Hapus, hanya bila sudah ada kunci. */}
                {row && (
                  // Fragment: pembungkus tanpa elemen HTML.
                  <>
                    {/* Tombol Uji ulang, hanya untuk penyedia yang sudah diperiksa. */}
                    {info.verified && (
                      // Tombol (bisa diklik; kelas Tailwind).
                      <button type="button" onClick={retest} disabled={working || !usable} aria-busy={busy === "test"} className={SECONDARY_BUTTON}>
                        {/* Ikon: spinner saat menguji, selain itu ikon segarkan. */}
                        {busy === "test" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}
                        {/* Teks tombol sesuai keadaan. */}
                        {busy === "test" ? "Menguji..." : "Uji ulang"}
                      </button>
                    )}
                    {/* Tombol Hapus: membuka konfirmasi (belum menghapus). */}
                    <button
                      // Jenis button (bukan submit form).
                      type="button"
                      // Saat diklik: () => { setConfirming(true); setNotice(null); }.
                      onClick={() => { setConfirming(true); setNotice(null); }}
                      disabled={working}
                      // Label untuk pembaca layar.
                      aria-label={`Hapus kunci ${info.label}`}
                      // Kelas tampilan (Tailwind CSS).
                      className={SECONDARY_BUTTON}
                    >
                      {/* Ikon sampah dan teks. */}
                      <Trash2 className="h-4 w-4" aria-hidden="true" /> Hapus
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </form>
      )}

      {/* Pemberitahuan hasil terakhir, hanya bila ada (role alert untuk galat). */}
      {notice && (
        // Paragraf.
        <p
          // Atribut aksesibilitas untuk pembaca layar.
          role={notice.tone === "error" ? "alert" : "status"}
          // Kelas tampilan (Tailwind CSS).
          className={`mt-2 flex items-start gap-1.5 rounded-lg border-2 px-3 py-2 text-xs font-semibold ${NOTICE_STYLE[notice.tone]}`}
        >
          {/* Ikon sesuai nada pemberitahuan. */}
          {notice.tone === "ok" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
          {/* Teks pemberitahuan. */}
          <span>{notice.text}</span>
        </p>
      )}
    </li>
  );
}

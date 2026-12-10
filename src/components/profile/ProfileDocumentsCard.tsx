/**
 * ============================================================================================
 * profile/ProfileDocumentsCard.tsx : kartu "Dokumen tambahan (opsional)" di halaman Profil
 * ============================================================================================
 *
 * PERAN FILE
 * Pengguna bisa mengunggah dua dokumen opsional ke profilnya: transkrip nilai dan berkas portofolio (PDF, DOC, atau DOCX,
 * maksimal 5 MB). Agen (worker/ekstensi) hanya melampirkannya bila formulir lowongan memang punya kolom unggah yang cocok,
 * dan email lamaran melampirkannya hanya bila teks lowongan memintanya. File ini berisi DUA komponen: ProfileDocumentsCard
 * (kartu induk: memuat data dan memilih tampilan memuat/tidak tersedia/gagal/siap) dan DocumentSlot (satu slot per jenis
 * dokumen: unggah, lihat, ganti, hapus).
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipakai oleh src/routes/profile.tsx (`{user && <ProfileDocumentsCard userId={user.id} />}`).
 *   - Akses data lewat src/services/profileDocumentService.ts: getProfileDocuments (SELECT kolom di tabel profiles),
 *     uploadProfileDocument (Storage upload + UPDATE profiles), removeProfileDocument, openProfileDocument (signed URL 60 detik).
 *   - Aturan berkas (jenis, label, batas ukuran, tipe, nama): src/lib/profileDocuments.ts.
 *   - Berkas ada di bucket Storage privat `resumes` (sama dengan CV) di folder milik pengguna; path-nya disimpan di
 *     profiles.transcript_url dan profiles.portfolio_file_url. Pembaca di sisi lain: worker yang melampirkan berkas ke email atau ke kolom unggah
 *     formulir; pratinjau lampiran di frontend dihitung src/lib/emailAttachments.ts (cermin logika worker, hanya informasi).
 *
 * ANALOGI LARAVEL / MYSQL
 *   Mirip halaman profil Laravel dengan upload file ke disk private (`Storage::disk('private')->putFile()`), path-nya disimpan di
 *   kolom tabel users/profiles, dan "Lihat" memakai temporaryUrl() (URL bertanda tangan berumur pendek). Di sini upload dilakukan
 *   langsung dari browser ke Supabase Storage memakai sesi login pengguna (aturan akses ada di sisi Supabase, bukan di controller).
 *
 * DAFTAR ISI
 *   - CardState / SlotBusy      : tipe string untuk status kartu dan kesibukan slot.
 *   - btnBase / actionBtn / spinner : kelas Tailwind dan elemen spinner bersama.
 *   - ProfileDocumentsCard      : komponen induk: 4 state, effect pemuat, setOne, markUnavailable, JSX.
 *   - DocumentSlot              : komponen anak untuk satu jenis dokumen: fail, focusHeading, onPick, onView, onRemove, JSX.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   1. "Bagaimana pengguna melihat berkas kalau bucket-nya privat?"
 *      openProfileDocument() membuat signed URL (URL bertanda tangan) yang berlaku 60 detik lewat storage.createSignedUrl. Tab baru dibuka
 *      dan diarahkan ke URL itu; sesudah 60 detik URL kedaluwarsa dan tidak bisa dibagikan.
 *   2. "Kenapa tab baru dibuka SEBELUM await di onView?"
 *      Browser (terutama Safari) memblokir window.open yang dipanggil setelah await karena dianggap popup, bukan hasil klik langsung.
 *      Jadi tab kosong dibuka saat klik, lalu alamatnya diisi sesudah URL siap. tab.opener = null memutus akses tab itu ke halaman Applify.
 *   3. "Apa yang terjadi bila migrasi kolom transcript_url/portfolio_file_url belum dijalankan?"
 *      Service melempar DocumentsUnavailableError; kartu berganti ke keadaan "unavailable" dan menampilkan pemberitahuan, sedangkan
 *      halaman profil lainnya tetap berjalan.
 *   4. "Apa gunanya variabel `cancelled` di useEffect?"
 *      Pemuatan data asinkron. Bila komponen dicopot atau userId/reloadKey berubah sebelum jawaban tiba, cleanup mengubah cancelled
 *      menjadi true sehingga jawaban lama tidak mengubah state.
 */

// React = pustaka UI. Hook yang dipakai:
//  - useState    : variabel milik komponen; setX(nilai) menyimpan nilai baru DAN memicu render ulang (fungsi komponen dipanggil lagi,
//                  hasil JSX dibandingkan dengan yang lama, hanya selisihnya yang diubah di browser). Analogi: variabel Livewire.
//  - useEffect   : kode yang jalan SESUDAH tampil, dan jalan ulang bila nilai di array dependensi berubah; fungsi yang dikembalikannya = cleanup.
//  - useRef      : kotak penyimpan nilai yang bertahan antar render; di sini dipakai menyimpan referensi ke elemen DOM (input berkas dan judul).
//  - useCallback : menyimpan (cache) sebuah fungsi antar render supaya identitasnya sama selama dependensinya tidak berubah.
import { useCallback, useEffect, useRef, useState } from "react";
// lucide-react = pustaka ikon SVG; tiap ikon adalah komponen. Eye = lihat, Upload = unggah, RefreshCw = ganti/muat ulang, Trash2 = hapus,
// FileCheck2 = berkas sudah ada, FolderOpen = ikon judul kartu, Loader2 = spinner.
import { Eye, FileCheck2, FolderOpen, Loader2, RefreshCw, Trash2, Upload } from "lucide-react";
// sonner = pustaka toast (notifikasi kecil yang muncul sebentar), mirip session()->flash() di Laravel tetapi tampil seketika tanpa pindah halaman.
import { toast } from "sonner";
// describeError(err, cadangan) = galat apa pun -> kalimat Indonesia yang ramah pengguna (memakai kalimat cadangan bila tak dikenali). Alias "@/" = folder src/.
import { describeError } from "@/lib/authErrors";
// Dari src/lib/profileDocuments.ts (aturan dokumen, murni tanpa React):
//  - DOCUMENT_ACCEPT   : nilai atribut `accept` input berkas (.pdf,.doc,.docx + tipe MIME).
//  - DOCUMENT_KINDS    : daftar jenis dokumen ["transcript", "portfolio"].
//  - DOCUMENT_LABEL    : jenis -> nama tampilan ("Transkrip nilai", "Portofolio (berkas)").
//  - DOCUMENTS_UNAVAILABLE : teks "Dokumen tambahan belum tersedia."
//  - documentFileLabel(path)  : path penyimpanan -> nama berkas untuk ditampilkan.
//  - type DocumentKind, DocumentRef : tipe jenis dokumen dan rujukan berkas { path, fileName } (hanya tipe, hilang saat build).
import {
  DOCUMENT_ACCEPT, // nilai atribut accept untuk input file (ekstensi yang diizinkan)
  DOCUMENT_KINDS, // daftar jenis dokumen tambahan: transcript dan portfolio
  DOCUMENT_LABEL, // peta jenis dokumen -> label tampil
  DOCUMENTS_UNAVAILABLE, // pesan bila kolom dokumen belum ada di database
  documentFileLabel, // mengambil nama berkas yang enak dibaca dari path penyimpanan
  type DocumentKind, // tipe: salah satu jenis dokumen
  type DocumentRef, // tipe: rujukan dokumen { path, fileName }
// Akhir impor dari lib/profileDocuments: aturan jenis dan ukuran berkas.
} from "@/lib/profileDocuments";
// Dari src/services/profileDocumentService.ts (lapisan akses data, mirip kelas Service/Repository di Laravel):
//  - DocumentsUnavailableError : kolom dokumen belum ada di database (migrasi belum dijalankan).
//  - ProfileDocumentError      : galat berpesan Indonesia yang siap dibaca pengguna.
//  - getProfileDocuments / uploadProfileDocument / removeProfileDocument / openProfileDocument : baca, unggah, hapus, buat URL lihat.
//  - type ProfileDocuments     : peta jenis -> DocumentRef atau null.
import {
  DocumentsUnavailableError, // galat khusus: kolom dokumen belum tersedia di database
  ProfileDocumentError, // galat umum dokumen dengan pesan berbahasa Indonesia
  getProfileDocuments, // membaca path dokumen dari tabel profiles
  openProfileDocument, // meminta URL bertanda tangan sementara untuk melihat berkas
  removeProfileDocument, // menghapus rujukan di profiles dan objek di storage
  uploadProfileDocument, // mengunggah berkas ke storage lalu menyimpan path ke profiles
  type ProfileDocuments, // tipe: peta jenis dokumen -> rujukan atau null
// Akhir impor dari profileDocumentService: pembaca dan penyimpan dokumen.
} from "@/services/profileDocumentService";

// Dua tipe "union literal" (nilainya hanya boleh salah satu string; compiler menolak string lain), mirip enum:
// CardState : status kartu induk ("loading" memuat, "ready" siap, "unavailable" kolom belum ada, "failed" gagal memuat).
// SlotBusy  : pekerjaan yang sedang berjalan pada satu slot ("" = tidak ada, atau "upload" / "view" / "remove").
type CardState = "loading" | "ready" | "unavailable" | "failed";
type SlotBusy = "" | "upload" | "view" | "remove"; // tipe: aksi yang sedang berjalan pada satu slot ("" = tidak ada)

// String kelas Tailwind CSS (gaya langsung di atribut class). btnBase = dasar tombol (min-h-11 = tinggi sentuh 44 px; `disabled:` = gaya saat dimatikan);
// actionBtn = btnBase + warna netral; spinner = elemen ikon putar yang dipakai ulang di beberapa tempat (elemen React boleh dipakai ulang karena hanya deskripsi).
const btnBase = "min-h-11 px-4 rounded-lg border-2 text-sm font-medium inline-flex items-center justify-center gap-2 transition disabled:opacity-60 disabled:cursor-not-allowed";
const actionBtn = `${btnBase} border-black/[8%] bg-black/[4%] hover:bg-black/[7%]`; // kelas tombol sekunder = dasar btnBase + latar abu
const spinner = <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />; // ikon spinner kecil yang dipakai ulang di beberapa tombol

/**
 * Kartu induk. Prop `{ userId }: { userId: string }` = destructuring objek props sekaligus tipe inline.
 *
 * Langkah kerja: (1) siapkan 4 state; (2) effect memuat dokumen dari server setiap userId atau reloadKey berubah; (3) bagikan dua fungsi kecil
 * (setOne, markUnavailable) ke anak; (4) gambar salah satu dari empat keadaan menurut `state`.
 * Efek samping: SELECT ke tabel profiles lewat service. Tidak menulis apa pun sendiri; penulisan dilakukan DocumentSlot.
 * Kalau diubah: bila `[userId, reloadKey]` pada effect diganti `[]`, tombol "Muat ulang" tidak lagi memicu pemuatan ulang.
 */
/**
 * Kartu "Dokumen tambahan (opsional)": transkrip nilai dan berkas portofolio. Tampilannya mengikuti kartu CV
 * (ResumeCard di routes/profile.tsx). Berkas disimpan di bucket privat `resumes` dan path-nya di kolom profil
 * (services/profileDocumentService.ts). Agen hanya melampirkannya bila formulir lowongan punya kolom unggah yang cocok.
 * Bila kolomnya belum ada di database, kartu menampilkan pemberitahuan dan halaman profil tetap jalan.
 */
export default function ProfileDocumentsCard({ userId }: { userId: string }) {
  // ---- State kartu (bentuk: const [nilai, setNilai] = useState(awal); `useState<Tipe>` = generics yang menyebut tipe nilai) ----
  // docs      : dokumen yang tersimpan per jenis (null = belum ada).
  const [docs, setDocs] = useState<ProfileDocuments>({ transcript: null, portfolio: null });
  // state     : keadaan kartu (loading/ready/unavailable/failed); menentukan bagian JSX yang digambar.
  const [state, setState] = useState<CardState>("loading");
  // loadError : pesan galat pemuatan untuk keadaan "failed".
  const [loadError, setLoadError] = useState("");
  // reloadKey : angka yang dinaikkan saat pengguna menekan "Muat ulang"; karena ada di dependensi effect, menaikkannya memicu pemuatan ulang.
  const [reloadKey, setReloadKey] = useState(0);

  /**
   * Effect pemuat: jalan saat pertama tampil dan setiap `userId` atau `reloadKey` berubah.
   * Langkah: cancelled = false -> state "loading", kosongkan galat -> getProfileDocuments(userId) -> sukses: simpan dokumen dan state "ready";
   * galat: DocumentsUnavailableError -> state "unavailable"; galat lain -> pesan (ProfileDocumentError membawa pesan sendiri, selain itu describeError)
   * dan state "failed". Setiap jawaban dicek `if (cancelled) return;` dulu. Cleanup: cancelled = true.
   */
  // KONSEP: useEffect = kode "efek samping" yang dijalankan React SESUDAH komponen tergambar. Di sini ia memuat daftar dokumen dari server. Analogi Laravel: seperti method index() controller yang dipanggil tiap halaman dibuka, tetapi di sini dipicu juga oleh perubahan data.
  // Dependency array [userId, reloadKey]: efek diulang bila userId berganti atau reloadKey naik (tombol "Muat ulang" menaikkan reloadKey). Kalau diubah: [] = hanya sekali, sehingga Muat ulang tidak berfungsi; tanpa array = jalan tiap render (permintaan berulang tanpa henti).
  // Cara lain yang hasilnya sama: useQuery dari TanStack Query (status loading, galat, dan cache diurus pustaka), atau async function di dalam efek dengan try/await alih-alih .then/.catch. Flag cancelled di bawah mencegah setState sesudah komponen dilepas atau userId berganti.
  useEffect(() => {
    // Penanda "hasil ini sudah tidak relevan". Cleanup (di bawah) mengubahnya jadi true; jawaban lama yang terlambat tidak boleh menimpa state.
    let cancelled = false;
    setState("loading"); // mulai dari keadaan memuat (spinner tampil)
    setLoadError(""); // bersihkan galat dari percobaan sebelumnya
    // Rantai Promise: `.then(sukses).catch(galat)` setara try/await/catch. Promise = hasil panggilan jaringan yang selesai nanti.
    getProfileDocuments(userId)
      .then((found) => { // sukses: found = { transcript, portfolio }
        if (cancelled) return; // abaikan hasil bila efek sudah dibatalkan (cleanup jalan lebih dulu)
        setDocs(found); // simpan dokumen ke state
        setState("ready"); // tampilkan daftar slot
      })
      .catch((err) => { // galat dari server atau jaringan
        if (cancelled) return; // abaikan bila sudah dibatalkan
        // `instanceof` = memeriksa jenis galat. Kolom dokumen belum ada di database -> kartu menampilkan pemberitahuan, bukan galat merah.
        if (err instanceof DocumentsUnavailableError) {
          setState("unavailable"); // kolom dokumen belum ada di database: tampilkan pesan "belum tersedia"
          return; // berhenti, bukan galat merah
        }
        setLoadError(err instanceof ProfileDocumentError ? err.message : describeError(err, "Dokumen tambahan belum bisa dimuat. Coba lagi.")); // pesan galat yang sudah ramah bila dari ProfileDocumentError, selain itu diterjemahkan describeError
        setState("failed"); // tampilkan keadaan gagal dengan tombol Muat ulang
      });
    // Fungsi cleanup yang dikembalikan effect: dijalankan React sebelum effect berikutnya atau saat komponen dicopot.
    return () => { cancelled = true; };
  }, [userId, reloadKey]); // dependency array: ulangi efek bila userId atau reloadKey berubah

  /**
   * setOne(kind, value): memperbarui satu jenis dokumen di state `docs`. `setDocs((prev) => ({ ...prev, [kind]: value }))` = updater function: salin
   * semua properti lama (`...prev`, spread) lalu timpa satu properti dengan nama dari variabel `kind` (computed property name `[kind]`).
   * Dibungkus useCallback dengan dependensi [] agar identitas fungsinya tetap. Catatan: DocumentSlot tidak dibungkus memo dan `onChange` di JSX tetap
   * dibuat baru tiap render, jadi manfaat nyatanya kecil; alasan pastinya tidak tercatat di kode, kemungkinan kebiasaan penulisan.
   */
  // useCallback menjaga identitas fungsi tetap sama antar render (dependency []), supaya anak yang menerimanya tidak dianggap berubah. Fungsi ini mengganti satu jenis dokumen di state: {...prev, [kind]: value} menyalin objek lama lalu menimpa satu kunci (nama kunci dihitung dari variabel kind).
  const setOne = useCallback((kind: DocumentKind, value: DocumentRef | null) => setDocs((prev) => ({ ...prev, [kind]: value })), []);
  // Dipanggil anak (DocumentSlot) bila server memberi tahu kolom dokumen belum ada saat unggah/hapus; kartu langsung beralih ke "unavailable".
  // Tandai seluruh kartu sebagai "unavailable"; dipanggil slot bila kolom dokumen ternyata belum ada.
  const markUnavailable = useCallback(() => setState("unavailable"), []);

  // ---- Struktur JSX kartu ----
  // <section> (aria-labelledby = judul) berisi judul dengan ikon, dua baris petunjuk (opsional; PDF/DOC/DOCX maksimal 5 MB), lalu <div aria-busy> yang memuat
  // SATU dari empat blok menurut `state`: "loading" (spinner), "unavailable" (kotak kuning DOCUMENTS_UNAVAILABLE), "failed" (pesan + tombol "Muat ulang" yang
  // menaikkan reloadKey), "ready" (satu <DocumentSlot> per jenis lewat DOCUMENT_KINDS.map; `key={kind}` wajib unik). Pola `{kondisi && <X/>}` = tampilkan X
  // hanya bila kondisi benar (@if).
  // Kartu Dokumen tambahan (section dengan judul yang diacu aria-labelledby). Isinya satu slot per jenis dokumen.
  return (
    // Pembungkus kartu dengan judul yang diacu aria-labelledby.
    <section aria-labelledby="docs-heading" className="glass rounded-2xl p-5 md:p-6">
      {/* Judul kartu dengan ikon folder. */}
      <h2 id="docs-heading" className="font-semibold flex items-center gap-2">
        {/* Ikon folder dan judul kartu. */}
        <FolderOpen className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" /> Dokumen tambahan (opsional)
      </h2>
      {/* Penjelasan: dokumen hanya dilampirkan agen bila formulir lowongan memintanya. */}
      <p id="docs-hint" className="mt-1 text-xs text-muted-foreground">
        {/* Penjelasan bahwa dokumen tambahan bersifat opsional. */}
        Opsional. Agen hanya melampirkannya bila formulir lowongan memintanya.
      </p>
      {/* Batas jenis dan ukuran berkas. */}
      <p className="mt-0.5 text-xs text-muted-foreground">PDF, DOC, atau DOCX, maksimal 5 MB.</p>

      {/* Wadah isi; aria-busy memberi tahu pembaca layar bahwa isi sedang dimuat. */}
      <div className="mt-4" aria-busy={state === "loading"}>
        {/* Keadaan loading: spinner dan teks. */}
        {state === "loading" && (
          // Keadaan memuat: paragraf status dengan spinner.
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            {/* Spinner dan teks memuat. */}
            {spinner} Memuat dokumen...
          </p>
        )}

        {/* Keadaan unavailable: pesan kuning bahwa fitur belum tersedia. */}
        {state === "unavailable" && (
          // Keadaan tidak tersedia: pesan kuning untuk fitur yang belum aktif.
          <p className="rounded-lg border border-amber-300/70 bg-amber-50 px-3 py-2 text-xs text-amber-900" role="status">
            {/* Teks pesan tidak tersedia. */}
            {DOCUMENTS_UNAVAILABLE}
          </p>
        )}

        {/* Keadaan failed: pesan galat merah dan tombol Muat ulang (menaikkan reloadKey sehingga useEffect memuat lagi). */}
        {state === "failed" && (
          // Keadaan gagal: wadah pesan galat dan tombol muat ulang.
          <div className="space-y-3">
            {/* Pesan galat yang dibacakan pembaca layar sebagai alert. */}
            <p className="text-xs text-red-600" role="alert">{loadError}</p>
            {/* Tombol Muat ulang: menaikkan reloadKey sehingga data dimuat lagi. */}
            <button type="button" onClick={() => setReloadKey((k) => k + 1)} className={actionBtn}>
              {/* Ikon dan teks tombol Muat ulang. */}
              <RefreshCw className="h-4 w-4" aria-hidden="true" /> Muat ulang
            </button>
          </div>
        )}

        {/* Keadaan ready: satu DocumentSlot per jenis dokumen. */}
        {state === "ready" && (
          // Keadaan siap: kontainer untuk satu slot per jenis dokumen.
          <div className="space-y-4">
            {/* Satu slot per jenis (DOCUMENT_KINDS.map); value = dokumen yang sudah ada atau null; onChange memperbarui state induk. */}
            {DOCUMENT_KINDS.map((kind) => (
              // Satu slot dokumen per jenis; onChange meneruskan perubahan ke induk.
              <DocumentSlot key={kind} userId={userId} kind={kind} value={docs[kind]} onChange={(v) => setOne(kind, v)} onUnavailable={markUnavailable} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

/**
 * Satu slot dokumen (transkrip atau portofolio). Komponen anak ini punya state sendiri.
 *
 * @param userId         id pengguna (untuk path penyimpanan dan filter profil).
 * @param kind           jenis dokumen: "transcript" atau "portfolio".
 * @param value          rujukan berkas yang tersimpan { path, fileName } atau null bila belum ada.
 * @param onChange       dipanggil dengan rujukan baru (setelah unggah) atau null (setelah hapus) agar induk memperbarui `docs`.
 * @param onUnavailable  dipanggil bila server menyatakan kolom dokumen belum ada.
 *
 * Tampilan: bila value null -> tombol "Unggah" (label yang menjadi pemicu <input type="file"> tersembunyi secara visual);
 * bila ada -> nama berkas + tombol Lihat, Ganti, Hapus.
 */
function DocumentSlot({ userId, kind, value, onChange, onUnavailable }: {
  userId: string; // id pengguna pemilik dokumen
  kind: DocumentKind; // jenis dokumen slot ini
  value: DocumentRef | null; // dokumen yang sudah ada, atau null bila belum diunggah
  onChange: (value: DocumentRef | null) => void; // callback untuk memberi tahu induk bahwa dokumen berubah
  onUnavailable: () => void; // callback bila kolom dokumen ternyata belum tersedia
// Akhir daftar properti komponen DocumentSlot.
}) {
  // label : nama tampilan jenis ("Transkrip nilai" atau "Portofolio (berkas)"); lower : versi huruf kecil untuk kalimat label aksesibilitas ("Lihat transkrip nilai").
  const label = DOCUMENT_LABEL[kind];
  const lower = label.toLowerCase(); // label huruf kecil untuk kalimat (misal "transcript")
  // ---- State slot ----
  // busy  : pekerjaan yang sedang berjalan ("" = idle); mematikan semua tombol dan menampilkan spinner pada tombol yang relevan.
  const [busy, setBusy] = useState<SlotBusy>("");
  // error : pesan galat slot ini; "" = tidak ada (paragraf merahnya tidak digambar).
  const [error, setError] = useState("");
  // useRef<Tipe>(null) = referensi ke elemen DOM. fileInput.current = elemen <input type="file"> (dipakai tombol "Ganti" untuk memicu dialog pilih berkas lewat .click()).
  // heading.current = elemen <h3> judul slot (target fokus). Nilainya terisi React setelah elemen tampil; sebelum itu null.
  const fileInput = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null); // ref ke judul slot untuk memindahkan fokus keyboard setelah aksi
  // ID elemen yang dibentuk dari jenis dokumen supaya unik per slot dan bisa dirujuk atribut aria (label<->input, judul<->grup, galat).
  const inputId = `doc-file-${kind}`;
  const headingId = `doc-heading-${kind}`; // id judul slot (dipakai aria-labelledby)
  const errorId = `doc-error-${kind}`; // id kotak galat slot (dipakai aria-describedby)

  /**
   * Penanganan galat terpusat untuk unggah/lihat/hapus. `err: unknown` = tipe paling aman untuk galat (JavaScript boleh melempar apa saja).
   * Langkah: bila DocumentsUnavailableError -> beri tahu induk (onUnavailable) dan berhenti, tanpa toast; selain itu ambil pesan (ProfileDocumentError membawa pesan
   * Indonesia sendiri, selain itu describeError dengan kalimat cadangan), tampilkan di paragraf galat DAN toast.
   */
  const fail = (err: unknown, fallback: string) => {
    // Kolom dokumen belum ada di database: serahkan ke induk agar seluruh kartu berganti ke keadaan "unavailable".
    if (err instanceof DocumentsUnavailableError) {
      onUnavailable(); // beri tahu induk: fitur belum tersedia
      return; // berhenti: bukan galat untuk ditampilkan di slot
    }
    const message = err instanceof ProfileDocumentError ? err.message : describeError(err, fallback); // pesan galat ramah: dari ProfileDocumentError langsung, selain itu lewat describeError
    setError(message); // tampilkan di kotak galat slot
    toast.error(message); // tampilkan juga sebagai toast
  };

  // window.setTimeout(fungsi, 0) menunda ke giliran berikutnya sehingga React sempat menggambar ulang dulu. `heading.current?.focus()` = optional chaining: panggil focus()
  // hanya bila elemennya ada. Judul memakai tabIndex={-1} agar bisa difokuskan lewat kode tanpa masuk urutan Tab.
  // Input berkas disembunyikan saat dokumen sudah ada; fokus dipindah ke judul slot supaya tidak hilang.
  const focusHeading = () => window.setTimeout(() => heading.current?.focus(), 0);

  /**
   * Handler saat pengguna memilih berkas di <input type="file"> (onChange).
   *
   * Langkah: (1) ambil berkas pertama (`files?.[0]`, aman bila files null); (2) kosongkan nilai input supaya memilih berkas yang SAMA lagi tetap memicu onChange;
   * (3) tidak ada berkas -> keluar; (4) busy "upload"; (5) uploadProfileDocument(userId, kind, file) memvalidasi (ukuran 5 MB, tipe, magic bytes), mengunggah ke
   * Storage bucket `resumes`, menyimpan path di profiles, lalu menghapus berkas lama -> hasilnya diteruskan ke onChange; (6) toast sukses dan pindahkan fokus;
   * (7) galat -> fail(...); (8) finally busy "".
   * `React.ChangeEvent<HTMLInputElement>` = tipe event perubahan pada elemen input.
   * Kalau diubah: bila `e.target.value = ""` dihapus, memilih berkas yang sama dua kali berturut-turut tidak memicu unggah kedua.
   */
  // KONSEP: handler onChange input file. Berkas yang dipilih divalidasi dan diunggah di uploadProfileDocument (src/services/profileDocumentService.ts). Alurnya: validasi nama dan ukuran -> cek magic bytes -> unggah ke storage -> simpan path ke tabel profiles.
  // Contoh: pengguna memilih "Transkrip.pdf" (2 MB). Hasil: DocumentRef { path: ".../....pdf", fileName } lalu toast "Transkrip tersimpan". Bila berkasnya 9 MB atau bukan PDF/DOC/DOCX, ProfileDocumentError berisi alasan dan toast galat tampil; tidak ada yang tersimpan.
  // Kalau diubah: bila e.target.value tidak dikosongkan, memilih berkas yang sama dua kali berturut-turut tidak memicu onChange. Bila finally dihapus, tombol tersangkut dalam keadaan busy setelah galat.
  const onPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; // berkas pertama yang dipilih (?. aman bila daftar kosong)
    e.target.value = ""; // kosongkan input agar berkas yang sama bisa dipilih lagi
    if (!file) return; // tidak ada berkas: berhenti
    setError(""); // bersihkan galat lama
    setBusy("upload"); // tandai sedang mengunggah (tombol mati, spinner tampil)
    try { // unggah bisa gagal di jaringan atau validasi
      onChange(await uploadProfileDocument(userId, kind, file)); // unggah lalu langsung beri tahu induk dengan DocumentRef hasilnya
      toast.success(`${label} tersimpan`); // beri tahu pengguna
      focusHeading(); // pindahkan fokus ke judul slot
    } catch (err) { // galat dari validasi, storage, atau profiles
      fail(err, `${label} belum terunggah. Coba lagi.`); // tampilkan galat dengan pesan cadangan
    } finally { // selalu jalan: lepas penanda sibuk
      setBusy(""); // kembali ke keadaan tidak sibuk
    }
  };

  /**
   * Handler tombol "Lihat": membuka berkas di tab baru lewat signed URL (URL bertanda tangan, berlaku 60 detik).
   *
   * Langkah: (1) tidak ada value -> keluar; (2) busy "view"; (3) buka tab kosong SEKARANG (masih dalam klik pengguna) dan putus `opener`;
   * (4) openProfileDocument(kind, path) -> storage.createSignedUrl(path, 60); (5) arahkan tab ke URL itu; bila popup diblokir (tab null), pindahkan halaman ini sendiri;
   * (6) galat -> tutup tab kosong dan fail(...); (7) finally busy "".
   * Kalau diubah: memindahkan window.open ke SESUDAH await membuat Safari memblokirnya sebagai popup.
   */
  // Membuka dokumen: server mengembalikan URL bertanda tangan yang berlaku 60 detik. Tab kosong dibuka SEBELUM await karena browser hanya mengizinkan window.open yang dipicu langsung oleh klik (bila dibuka sesudah await, sering diblokir pop-up).
  const onView = async () => {
    if (!value) return; // tanpa dokumen tidak ada yang dibuka
    setError(""); // bersihkan galat lama
    setBusy("view"); // tandai sedang membuka
    // Tab dibuka saat klik, sebelum await, supaya Safari tidak memblokirnya sebagai popup. Alamatnya diisi
    // setelah signed URL jadi; opener diputus supaya berkasnya tidak bisa mengakses tab Applify.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null; // putus hubungan tab baru dengan halaman ini (keamanan: tab tidak bisa mengakses window.opener)
    try { // galat saat meminta URL
      // url = alamat sementara (signed URL) ke berkas privat; tidak disimpan di mana pun.
      const url = await openProfileDocument(kind, value.path);
      if (tab) tab.location.href = url; // arahkan tab yang sudah dibuka ke URL dokumen
      else window.location.assign(url); // bila pop-up diblokir, buka di tab yang sama
    } catch (err) { // galat saat meminta URL
      tab?.close(); // tutup tab kosong yang tadi dibuka
      fail(err, `${label} belum bisa dibuka. Coba lagi.`); // tampilkan galat
    } finally { // selalu jalan
      setBusy(""); // lepas penanda sibuk
    }
  };

  /**
   * Handler tombol "Hapus": busy "remove" -> removeProfileDocument(userId, kind) (kosongkan kolom di profiles lebih dulu, baru hapus objek di Storage; gagal menghapus
   * objek tidak dianggap galat) -> onChange(null) -> toast dan pindahkan fokus. Galat -> fail(...). finally busy "".
   * Catatan: tidak ada dialog konfirmasi; satu klik langsung menghapus.
   */
  // Menghapus dokumen: removeProfileDocument mengosongkan kolom di profiles lalu menghapus objek di storage. Tidak ada konfirmasi di sini; klik Hapus langsung menjalankan.
  const onRemove = async () => {
    setError(""); // bersihkan galat lama
    setBusy("remove"); // tandai sedang menghapus
    try { // penghapusan bisa gagal
      await removeProfileDocument(userId, kind); // hapus di server
      onChange(null); // beri tahu induk: dokumen jadi null
      toast.success(`${label} dihapus`); // beri tahu pengguna
      focusHeading(); // pindahkan fokus ke judul slot
    } catch (err) { // galat dari server
      fail(err, `${label} belum terhapus. Coba lagi.`); // tampilkan galat
    } finally { // selalu jalan
      setBusy(""); // lepas penanda sibuk
    }
  };

  // working     : ada pekerjaan berjalan di slot ini (mematikan semua tombol dan input).
  // describedBy : id elemen yang menjelaskan input untuk pembaca layar: petunjuk umum, ditambah pesan galat bila ada.
  const working = busy !== "";
  const describedBy = error ? `docs-hint ${errorId}` : "docs-hint"; // id yang dibacakan pembaca layar sebagai deskripsi input: petunjuk, ditambah galat bila ada

  // ---- Struktur JSX slot ----
  // <div role="group"> berlabel judul (<h3> yang bisa difokuskan lewat kode) berisi: <input type="file"> (accept = DOCUMENT_ACCEPT; disembunyikan bila berkas sudah ada,
  // kelas "peer sr-only" bila belum agar tetap bisa difokuskan keyboard), lalu dua cabang: `!value` -> <label htmlFor> bergaya tombol "Unggah" (klik label membuka dialog
  // pilih berkas); `value` -> nama berkas (dipotong) + tiga tombol Lihat/Ganti/Hapus (Ganti memicu fileInput.current?.click()). Terakhir paragraf galat role="alert".
  return (
    // Grup slot dokumen dengan judul yang diacu aria-labelledby; aria-busy saat ada aksi berjalan.
    <div role="group" aria-labelledby={headingId} aria-busy={working} className="rounded-xl border border-black/[8%] bg-black/[2%] p-3">
      {/* Judul slot; ref heading dipakai memindahkan fokus; tabIndex -1 = bisa difokus lewat kode. */}
      <h3 id={headingId} ref={heading} tabIndex={-1} className="text-sm font-medium focus:outline-none">{label}</h3>

      {/* Wadah kontrol slot: input file dan tombol. */}
      <div className="mt-2">
        {/* Input file sungguhan. Bila dokumen sudah ada ia disembunyikan penuh dan dipicu tombol Ganti lewat ref; bila belum ada ia disembunyikan secara visual (sr-only) dan dipicu label. Mati saat ada aksi berjalan. */}
        {/* ref: menyimpan referensi input untuk tombol Ganti. */}
        {/* id: penghubung ke label dan pesan bantuan. */}
        {/* type=file: input pemilih berkas. */}
        {/* accept: membatasi jenis berkas yang boleh dipilih. */}
        {/* onChange: memproses berkas yang dipilih. */}
        {/* disabled: nonaktif saat ada aksi berjalan. */}
        {/* aria-describedby: mengaitkan input dengan teks bantuan dan galat. */}
        {/* aria-label: nama input untuk pembaca layar; berbeda bila sudah ada berkas. */}
        {/* className: disembunyikan bila sudah ada berkas, selain itu hanya disembunyikan secara visual. */}
        <input
          ref={fileInput}
          id={inputId}
          type="file"
          accept={DOCUMENT_ACCEPT}
          onChange={onPick}
          disabled={working}
          aria-describedby={describedBy}
          aria-label={value ? `Pilih berkas ${lower} pengganti` : `Pilih berkas ${lower}`}
          className={value ? "hidden" : "peer sr-only"}
        />

        {/* Slot kosong: label bergaya tombol Unggah yang membuka dialog pilih berkas lewat htmlFor. */}
        {!value && (
          // Slot kosong: label bergaya tombol Unggah.
          // htmlFor: membuka dialog pilih berkas saat label diklik.
          // className: gaya tombol; tidak bisa diklik saat sedang berjalan.
          <label
            htmlFor={inputId}
            className={`${btnBase} w-full sm:w-auto border-[#0A5BE0]/30 bg-[#0A5BE0]/5 text-[#0A5BE0] hover:bg-[#0A5BE0]/10 peer-focus-visible:ring-2 peer-focus-visible:ring-[#0A5BE0] ${working ? "opacity-60 pointer-events-none" : "cursor-pointer"}`}
          >
            {/* Ikon: spinner saat mengunggah, selain itu ikon unggah. */}
            {busy === "upload" ? spinner : <Upload className="h-4 w-4" aria-hidden="true" />}
            {/* Teks tombol sesuai keadaan. */}
            {busy === "upload" ? "Mengunggah..." : "Unggah"}
          </label>
        )}

        {/* Slot terisi: nama berkas dan tombol Lihat, Ganti, Hapus. */}
        {value && (
          // Slot terisi: wadah nama berkas dan tombol aksi.
          <div className="space-y-3">
            {/* Baris nama berkas dengan ikon centang. */}
            <p className="flex min-w-0 items-center gap-2 text-sm font-medium">
              {/* Ikon berkas terpasang. */}
              <FileCheck2 className="h-4 w-4 shrink-0 text-green-700" aria-hidden="true" />
              {/* Nama berkas yang dipotong (truncate) bila panjang; title menampilkan nama lengkap saat kursor di atasnya. */}
              <span className="truncate" title={documentFileLabel(value.path)}>{documentFileLabel(value.path)}</span>
            </p>
            {/* Baris tombol aksi. */}
            <div className="flex flex-wrap gap-2">
              {/* Tombol Lihat: onView membuka dokumen di tab baru; mati saat ada aksi berjalan. */}
              <button type="button" onClick={onView} disabled={working} aria-label={`Lihat ${lower}`} className={actionBtn}>
                {/* Ikon dan teks tombol Lihat. */}
                {busy === "view" ? spinner : <Eye className="h-4 w-4" aria-hidden="true" />} Lihat
              </button>
              {/* Tombol Ganti: memicu klik pada input file tersembunyi lewat ref. */}
              <button type="button" onClick={() => fileInput.current?.click()} disabled={working} aria-label={`Ganti ${lower}`} className={actionBtn}>
                {/* Ikon dan teks tombol Ganti. */}
                {busy === "upload" ? spinner : <RefreshCw className="h-4 w-4" aria-hidden="true" />} Ganti
              </button>
              {/* Tombol Hapus: onRemove; teks merah karena tindakan merusak. */}
              <button type="button" onClick={onRemove} disabled={working} aria-label={`Hapus ${lower}`} className={`${actionBtn} text-red-700`}>
                {/* Ikon dan teks tombol Hapus. */}
                {busy === "remove" ? spinner : <Trash2 className="h-4 w-4" aria-hidden="true" />} Hapus
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Kotak galat slot, hanya bila error tidak kosong (role alert). */}
      {error && <p id={errorId} className="mt-3 text-xs text-red-600" role="alert">{error}</p>}
    </div>
  );
}

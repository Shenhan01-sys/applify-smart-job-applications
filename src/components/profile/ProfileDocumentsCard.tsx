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
  DOCUMENT_ACCEPT,
  DOCUMENT_KINDS,
  DOCUMENT_LABEL,
  DOCUMENTS_UNAVAILABLE,
  documentFileLabel,
  type DocumentKind,
  type DocumentRef,
} from "@/lib/profileDocuments";
// Dari src/services/profileDocumentService.ts (lapisan akses data, mirip kelas Service/Repository di Laravel):
//  - DocumentsUnavailableError : kolom dokumen belum ada di database (migrasi belum dijalankan).
//  - ProfileDocumentError      : galat berpesan Indonesia yang siap dibaca pengguna.
//  - getProfileDocuments / uploadProfileDocument / removeProfileDocument / openProfileDocument : baca, unggah, hapus, buat URL lihat.
//  - type ProfileDocuments     : peta jenis -> DocumentRef atau null.
import {
  DocumentsUnavailableError,
  ProfileDocumentError,
  getProfileDocuments,
  openProfileDocument,
  removeProfileDocument,
  uploadProfileDocument,
  type ProfileDocuments,
} from "@/services/profileDocumentService";

// Dua tipe "union literal" (nilainya hanya boleh salah satu string; compiler menolak string lain), mirip enum:
// CardState : status kartu induk ("loading" memuat, "ready" siap, "unavailable" kolom belum ada, "failed" gagal memuat).
// SlotBusy  : pekerjaan yang sedang berjalan pada satu slot ("" = tidak ada, atau "upload" / "view" / "remove").
type CardState = "loading" | "ready" | "unavailable" | "failed";
type SlotBusy = "" | "upload" | "view" | "remove";

// String kelas Tailwind CSS (gaya langsung di atribut class). btnBase = dasar tombol (min-h-11 = tinggi sentuh 44 px; `disabled:` = gaya saat dimatikan);
// actionBtn = btnBase + warna netral; spinner = elemen ikon putar yang dipakai ulang di beberapa tempat (elemen React boleh dipakai ulang karena hanya deskripsi).
const btnBase = "min-h-11 px-4 rounded-lg border-2 text-sm font-medium inline-flex items-center justify-center gap-2 transition disabled:opacity-60 disabled:cursor-not-allowed";
const actionBtn = `${btnBase} border-black/[8%] bg-black/[4%] hover:bg-black/[7%]`;
const spinner = <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />;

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
  useEffect(() => {
    // Penanda "hasil ini sudah tidak relevan". Cleanup (di bawah) mengubahnya jadi true; jawaban lama yang terlambat tidak boleh menimpa state.
    let cancelled = false;
    setState("loading");
    setLoadError("");
    // Rantai Promise: `.then(sukses).catch(galat)` setara try/await/catch. Promise = hasil panggilan jaringan yang selesai nanti.
    getProfileDocuments(userId)
      .then((found) => {
        if (cancelled) return;
        setDocs(found);
        setState("ready");
      })
      .catch((err) => {
        if (cancelled) return;
        // `instanceof` = memeriksa jenis galat. Kolom dokumen belum ada di database -> kartu menampilkan pemberitahuan, bukan galat merah.
        if (err instanceof DocumentsUnavailableError) {
          setState("unavailable");
          return;
        }
        setLoadError(err instanceof ProfileDocumentError ? err.message : describeError(err, "Dokumen tambahan belum bisa dimuat. Coba lagi."));
        setState("failed");
      });
    // Fungsi cleanup yang dikembalikan effect: dijalankan React sebelum effect berikutnya atau saat komponen dicopot.
    return () => { cancelled = true; };
  }, [userId, reloadKey]);

  /**
   * setOne(kind, value): memperbarui satu jenis dokumen di state `docs`. `setDocs((prev) => ({ ...prev, [kind]: value }))` = updater function: salin
   * semua properti lama (`...prev`, spread) lalu timpa satu properti dengan nama dari variabel `kind` (computed property name `[kind]`).
   * Dibungkus useCallback dengan dependensi [] agar identitas fungsinya tetap. Catatan: DocumentSlot tidak dibungkus memo dan `onChange` di JSX tetap
   * dibuat baru tiap render, jadi manfaat nyatanya kecil; alasan pastinya tidak tercatat di kode, kemungkinan kebiasaan penulisan.
   */
  const setOne = useCallback((kind: DocumentKind, value: DocumentRef | null) => setDocs((prev) => ({ ...prev, [kind]: value })), []);
  // Dipanggil anak (DocumentSlot) bila server memberi tahu kolom dokumen belum ada saat unggah/hapus; kartu langsung beralih ke "unavailable".
  const markUnavailable = useCallback(() => setState("unavailable"), []);

  // ---- Struktur JSX kartu ----
  // <section> (aria-labelledby = judul) berisi judul dengan ikon, dua baris petunjuk (opsional; PDF/DOC/DOCX maksimal 5 MB), lalu <div aria-busy> yang memuat
  // SATU dari empat blok menurut `state`: "loading" (spinner), "unavailable" (kotak kuning DOCUMENTS_UNAVAILABLE), "failed" (pesan + tombol "Muat ulang" yang
  // menaikkan reloadKey), "ready" (satu <DocumentSlot> per jenis lewat DOCUMENT_KINDS.map; `key={kind}` wajib unik). Pola `{kondisi && <X/>}` = tampilkan X
  // hanya bila kondisi benar (@if).
  return (
    <section aria-labelledby="docs-heading" className="glass rounded-2xl p-5 md:p-6">
      <h2 id="docs-heading" className="font-semibold flex items-center gap-2">
        <FolderOpen className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" /> Dokumen tambahan (opsional)
      </h2>
      <p id="docs-hint" className="mt-1 text-xs text-muted-foreground">
        Opsional. Agen hanya melampirkannya bila formulir lowongan memintanya.
      </p>
      <p className="mt-0.5 text-xs text-muted-foreground">PDF, DOC, atau DOCX, maksimal 5 MB.</p>

      <div className="mt-4" aria-busy={state === "loading"}>
        {state === "loading" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            {spinner} Memuat dokumen...
          </p>
        )}

        {state === "unavailable" && (
          <p className="rounded-lg border border-amber-300/70 bg-amber-50 px-3 py-2 text-xs text-amber-900" role="status">
            {DOCUMENTS_UNAVAILABLE}
          </p>
        )}

        {state === "failed" && (
          <div className="space-y-3">
            <p className="text-xs text-red-600" role="alert">{loadError}</p>
            <button type="button" onClick={() => setReloadKey((k) => k + 1)} className={actionBtn}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" /> Muat ulang
            </button>
          </div>
        )}

        {state === "ready" && (
          <div className="space-y-4">
            {DOCUMENT_KINDS.map((kind) => (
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
  userId: string;
  kind: DocumentKind;
  value: DocumentRef | null;
  onChange: (value: DocumentRef | null) => void;
  onUnavailable: () => void;
}) {
  // label : nama tampilan jenis ("Transkrip nilai" atau "Portofolio (berkas)"); lower : versi huruf kecil untuk kalimat label aksesibilitas ("Lihat transkrip nilai").
  const label = DOCUMENT_LABEL[kind];
  const lower = label.toLowerCase();
  // ---- State slot ----
  // busy  : pekerjaan yang sedang berjalan ("" = idle); mematikan semua tombol dan menampilkan spinner pada tombol yang relevan.
  const [busy, setBusy] = useState<SlotBusy>("");
  // error : pesan galat slot ini; "" = tidak ada (paragraf merahnya tidak digambar).
  const [error, setError] = useState("");
  // useRef<Tipe>(null) = referensi ke elemen DOM. fileInput.current = elemen <input type="file"> (dipakai tombol "Ganti" untuk memicu dialog pilih berkas lewat .click()).
  // heading.current = elemen <h3> judul slot (target fokus). Nilainya terisi React setelah elemen tampil; sebelum itu null.
  const fileInput = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // ID elemen yang dibentuk dari jenis dokumen supaya unik per slot dan bisa dirujuk atribut aria (label<->input, judul<->grup, galat).
  const inputId = `doc-file-${kind}`;
  const headingId = `doc-heading-${kind}`;
  const errorId = `doc-error-${kind}`;

  /**
   * Penanganan galat terpusat untuk unggah/lihat/hapus. `err: unknown` = tipe paling aman untuk galat (JavaScript boleh melempar apa saja).
   * Langkah: bila DocumentsUnavailableError -> beri tahu induk (onUnavailable) dan berhenti, tanpa toast; selain itu ambil pesan (ProfileDocumentError membawa pesan
   * Indonesia sendiri, selain itu describeError dengan kalimat cadangan), tampilkan di paragraf galat DAN toast.
   */
  const fail = (err: unknown, fallback: string) => {
    // Kolom dokumen belum ada di database: serahkan ke induk agar seluruh kartu berganti ke keadaan "unavailable".
    if (err instanceof DocumentsUnavailableError) {
      onUnavailable();
      return;
    }
    const message = err instanceof ProfileDocumentError ? err.message : describeError(err, fallback);
    setError(message);
    toast.error(message);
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
  const onPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    setBusy("upload");
    try {
      onChange(await uploadProfileDocument(userId, kind, file));
      toast.success(`${label} tersimpan`);
      focusHeading();
    } catch (err) {
      fail(err, `${label} belum terunggah. Coba lagi.`);
    } finally {
      setBusy("");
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
  const onView = async () => {
    if (!value) return;
    setError("");
    setBusy("view");
    // Tab dibuka saat klik, sebelum await, supaya Safari tidak memblokirnya sebagai popup. Alamatnya diisi
    // setelah signed URL jadi; opener diputus supaya berkasnya tidak bisa mengakses tab Applify.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    try {
      // url = alamat sementara (signed URL) ke berkas privat; tidak disimpan di mana pun.
      const url = await openProfileDocument(kind, value.path);
      if (tab) tab.location.href = url;
      else window.location.assign(url);
    } catch (err) {
      tab?.close();
      fail(err, `${label} belum bisa dibuka. Coba lagi.`);
    } finally {
      setBusy("");
    }
  };

  /**
   * Handler tombol "Hapus": busy "remove" -> removeProfileDocument(userId, kind) (kosongkan kolom di profiles lebih dulu, baru hapus objek di Storage; gagal menghapus
   * objek tidak dianggap galat) -> onChange(null) -> toast dan pindahkan fokus. Galat -> fail(...). finally busy "".
   * Catatan: tidak ada dialog konfirmasi; satu klik langsung menghapus.
   */
  const onRemove = async () => {
    setError("");
    setBusy("remove");
    try {
      await removeProfileDocument(userId, kind);
      onChange(null);
      toast.success(`${label} dihapus`);
      focusHeading();
    } catch (err) {
      fail(err, `${label} belum terhapus. Coba lagi.`);
    } finally {
      setBusy("");
    }
  };

  // working     : ada pekerjaan berjalan di slot ini (mematikan semua tombol dan input).
  // describedBy : id elemen yang menjelaskan input untuk pembaca layar: petunjuk umum, ditambah pesan galat bila ada.
  const working = busy !== "";
  const describedBy = error ? `docs-hint ${errorId}` : "docs-hint";

  // ---- Struktur JSX slot ----
  // <div role="group"> berlabel judul (<h3> yang bisa difokuskan lewat kode) berisi: <input type="file"> (accept = DOCUMENT_ACCEPT; disembunyikan bila berkas sudah ada,
  // kelas "peer sr-only" bila belum agar tetap bisa difokuskan keyboard), lalu dua cabang: `!value` -> <label htmlFor> bergaya tombol "Unggah" (klik label membuka dialog
  // pilih berkas); `value` -> nama berkas (dipotong) + tiga tombol Lihat/Ganti/Hapus (Ganti memicu fileInput.current?.click()). Terakhir paragraf galat role="alert".
  return (
    <div role="group" aria-labelledby={headingId} aria-busy={working} className="rounded-xl border border-black/[8%] bg-black/[2%] p-3">
      <h3 id={headingId} ref={heading} tabIndex={-1} className="text-sm font-medium focus:outline-none">{label}</h3>

      <div className="mt-2">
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

        {!value && (
          <label
            htmlFor={inputId}
            className={`${btnBase} w-full sm:w-auto border-[#0A5BE0]/30 bg-[#0A5BE0]/5 text-[#0A5BE0] hover:bg-[#0A5BE0]/10 peer-focus-visible:ring-2 peer-focus-visible:ring-[#0A5BE0] ${working ? "opacity-60 pointer-events-none" : "cursor-pointer"}`}
          >
            {busy === "upload" ? spinner : <Upload className="h-4 w-4" aria-hidden="true" />}
            {busy === "upload" ? "Mengunggah..." : "Unggah"}
          </label>
        )}

        {value && (
          <div className="space-y-3">
            <p className="flex min-w-0 items-center gap-2 text-sm font-medium">
              <FileCheck2 className="h-4 w-4 shrink-0 text-green-700" aria-hidden="true" />
              <span className="truncate" title={documentFileLabel(value.path)}>{documentFileLabel(value.path)}</span>
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={onView} disabled={working} aria-label={`Lihat ${lower}`} className={actionBtn}>
                {busy === "view" ? spinner : <Eye className="h-4 w-4" aria-hidden="true" />} Lihat
              </button>
              <button type="button" onClick={() => fileInput.current?.click()} disabled={working} aria-label={`Ganti ${lower}`} className={actionBtn}>
                {busy === "upload" ? spinner : <RefreshCw className="h-4 w-4" aria-hidden="true" />} Ganti
              </button>
              <button type="button" onClick={onRemove} disabled={working} aria-label={`Hapus ${lower}`} className={`${actionBtn} text-red-700`}>
                {busy === "remove" ? spinner : <Trash2 className="h-4 w-4" aria-hidden="true" />} Hapus
              </button>
            </div>
          </div>
        )}
      </div>

      {error && <p id={errorId} className="mt-3 text-xs text-red-600" role="alert">{error}</p>}
    </div>
  );
}

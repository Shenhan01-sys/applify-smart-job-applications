/**
 * ============================================================================================
 * ExtensionConnectCard.tsx : kartu "Hubungkan Ekstensi Chrome/Edge" di halaman Pengaturan
 * ============================================================================================
 *
 * PERAN FILE
 * Ekstensi Browser Applify (Chrome/Edge) adalah jalur kirim manual untuk portal yang butuh login pelamar
 * (JobStreet, Glints, Kalibrr, Dealls, Workday). Agar ekstensi boleh bertindak atas nama pengguna, ia butuh
 * TOKEN pendek bercakupan "extension:apply" (berlaku 8 jam). Kartu ini: (1) menampilkan cara memasang ekstensi
 * (unduh zip, langkah pasang), (2) membuat token lewat backend dan menitipkannya ke ekstensi secara OTOMATIS lewat
 * jembatan postMessage (tanpa salin-tempel), (3) bila ekstensi tidak menjawab, menampilkan token untuk disalin
 * manual, dan (4) menyediakan tombol "Putuskan semua perangkat" untuk mencabut semua token lama.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipakai oleh src/routes/settings.tsx (di bagian ekstensi; di file itu: <ExtensionConnectCard />).
 *   - Memanggil: automationApi.createExtensionToken() -> POST /api/extension/token dan
 *     automationApi.revokeAllExtensionTokens() -> POST /api/extension/revoke-all (src/services/automationApi.ts),
 *     serta logika jembatan di src/lib/extensionLink.ts (pingExtension, connectExtension, browserLinkDeps).
 *   - Sisi ekstensi yang menerima pesan: extension/src/content/webBridge.ts dan extension/src/lib/webBridge.ts.
 *   - Teks, unduhan, dan helper salin: src/lib/extensionConnect.ts. Metadata waktu habis token disimpan
 *     di localStorage lewat src/lib/extensionWaitReason.ts (hanya waktu habis, TIDAK pernah tokennya).
 *   - Sesudah terhubung, tugas `extension_apply` di antrean diambil ekstensi saat pengguna menyetujui lamaran
 *     di /approvals (lihat AgentManualSubmit.tsx dan OutcomeActions.tsx).
 *
 * ANALOGI LARAVEL
 *   Mirip halaman "API Tokens" Laravel Sanctum/Jetstream: tombol "Create API Token", token tampil sekali, tombol
 *   "Revoke all". Bedanya, token tidak diketik ke aplikasi lain oleh pengguna; halaman langsung menitipkannya ke
 *   ekstensi di browser yang sama lewat window.postMessage (seperti dua iframe/tab yang saling berbalas pesan).
 *
 * DAFTAR ISI
 *   - ExtensionTokenState : bentuk token yang sedang ditampilkan untuk jalur salin-tempel.
 *   - maskToken           : menyamarkan token untuk tampilan.
 *   - ExtensionConnectCard: komponen (named export). Effect ping saat halaman dibuka, handleGenerate,
 *                           handleRevokeAll, copyToken, dan JSX panel.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   1. "Apakah token ekstensi disimpan di localStorage?"
 *      Tidak. Token hanya hidup di state `issued` komponen ini (memori) dan hanya bila jalur otomatis gagal.
 *      Yang disimpan di localStorage hanya WAKTU HABIS token (metadata), agar kartu lain bisa menjelaskan "token habis".
 *   2. "Bagaimana halaman tahu ekstensi terpasang?"
 *      pingExtension() mengirim window.postMessage { type: "applify:ext-ping", nonce } ke halaman sendiri; content script
 *      ekstensi menjawab "applify:ext-hello". Tanpa jawaban dalam 1,2 detik, dianggap tidak terpasang.
 *   3. "Apa gunanya tombol 'Putuskan semua perangkat'?"
 *      Memanggil /api/extension/revoke-all. Server menaikkan versi minimum token, sehingga semua token lama (di perangkat
 *      lain) tidak lagi berlaku. Setelah itu halaman mencatat waktu habis = sekarang dan harus Hubungkan lagi.
 *   4. "Kenapa useEffect memakai variabel `alive`?"
 *      Ping itu asinkron. Bila komponen dicopot sebelum jawaban tiba, `alive` false mencegah setLinked dipanggil pada komponen mati.
 */

// React = pustaka UI. useState = variabel milik komponen (setX(nilai) menyimpan nilai baru dan membuat komponen digambar ulang:
// fungsi komponen dipanggil lagi dan hanya selisih JSX yang diubah di browser). useEffect = kode yang jalan SESUDAH komponen tampil,
// dan jalan ulang bila nilai di array dependensinya berubah (array kosong [] = hanya sekali, saat komponen pertama dipasang).
// Fungsi yang dikembalikan effect adalah "cleanup", dijalankan saat komponen dicopot.
import { useEffect, useState } from "react";
// useAuth = hook milik aplikasi yang mengembalikan pengguna login. Analogi: Auth::user() di Laravel. Alias "@/" = folder src/.
import { useAuth } from "@/contexts/AuthContext";
// automationApi = kumpulan fungsi pemanggil backend Fastify (src/services/automationApi.ts), mirip kelas Service yang memanggil route API.
import { automationApi } from "@/services/automationApi";
// describeApiError(err, fallback) = galat dari backend -> kalimat Indonesia yang aman ditampilkan (teks mentah server tidak ditampilkan).
import { describeApiError } from "@/lib/apiErrors";
// Dari src/lib/extensionConnect.ts: teks dan konstanta panduan pasang (alamat unduhan, nama berkas, versi uji, langkah pasang, peringatan
// tempel token), EXTENSION_TOKEN_TTL_SECONDS (8 jam dalam detik), copyToClipboard (menyalin teks dengan aman) dan describeTokenExpiry
// (kalimat "berlaku sampai ..." dari waktu habis).
import {
  EXTENSION_COPY_FAILED_TEXT,
  EXTENSION_DOWNLOAD_FILENAME,
  EXTENSION_DOWNLOAD_HREF,
  EXTENSION_DOWNLOAD_LABEL,
  EXTENSION_DOWNLOAD_VERSION,
  EXTENSION_GUIDE_HREF,
  EXTENSION_GUIDE_LINK_LABEL,
  EXTENSION_INSTALL_STEPS,
  EXTENSION_ZIP_STEPS,
  EXTENSION_ZIP_TROUBLE,
  EXTENSION_TOKEN_PASTE_WARNING,
  EXTENSION_TOKEN_TTL_SECONDS,
  copyToClipboard,
  describeTokenExpiry,
} from "@/lib/extensionConnect";
// Penyimpan metadata waktu habis token di localStorage (kunci milik aplikasi): hanya WAKTU, bukan token. read... mengembalikan ms atau null.
import { readStoredExtensionTokenExpiry, rememberExtensionTokenExpiry } from "@/lib/extensionWaitReason";
// Dari src/lib/extensionLink.ts (jembatan halaman <-> ekstensi lewat window.postMessage):
//  - connectExtension(deps) : buat token lalu titipkan ke ekstensi; hasil { status: "connected" | "manual" | "mint_failed" }.
//  - pingExtension()        : tanya apakah ekstensi ada dan sudah punya token, tanpa mengirim token.
//  - browserLinkDeps(...)   : menyusun dependensi nyata (window, localStorage, pembuat token) untuk connectExtension.
//  - EXTENSION_*_TEXT       : teks status (terhubung, tidak terjangkau, ditolak, catatan pembaruan otomatis).
import {
  EXTENSION_AUTO_RENEW_NOTE,
  EXTENSION_CONNECTED_TEXT,
  EXTENSION_NOT_REACHED_TEXT,
  EXTENSION_REJECTED_TEXT,
  browserLinkDeps,
  connectExtension,
  pingExtension,
} from "@/lib/extensionLink";
// lucide-react = pustaka ikon SVG; tiap ikon adalah komponen (Check/Copy = salin, Download = unduh zip, KeyRound = kunci,
// Loader2 = spinner, ShieldAlert = galat).
import { Check, Copy, Download, KeyRound, Loader2, ShieldAlert } from "lucide-react";

/**
 * Bentuk token yang sedang ditampilkan untuk jalur salin-tempel. `interface` = fitur TypeScript untuk mendeskripsikan bentuk objek,
 * dicek saat build. token = string token; expiresAt = waktu habis (ISO 8601); scope = cakupan izin ("extension:apply").
 */
interface ExtensionTokenState {
  token: string;
  expiresAt: string;
  scope: string;
}

/**
 * Menyamarkan token untuk tampilan: token yang lebih dari 24 karakter ditampilkan 16 karakter pertama + "..." + 8 karakter terakhir.
 * `slice(0, 16)` = potong dari awal; `slice(-8)` = 8 karakter dari belakang. Token yang pendek ditampilkan apa adanya.
 * Hanya untuk tampilan: tombol Salin menyalin token LENGKAP (issued.token), bukan hasil fungsi ini.
 * Kalau diubah: mengganti angka 24 mengubah kapan penyamaran berlaku; fungsi ini tidak memengaruhi keamanan token yang tersimpan.
 */
const maskToken = (token: string) =>
  token.length > 24 ? `${token.slice(0, 16)}...${token.slice(-8)}` : token;

/**
 * Komponen kartu (named export; di settings.tsx diimpor dengan kurung kurawal `{ ExtensionConnectCard }`, berbeda dengan
 * `export default` yang diimpor tanpa kurung). Tanpa props: semua data dari state sendiri dan useAuth.
 *
 * Alur tiap render: ambil user, siapkan 9 state, pasang effect ping sekali, definisikan tiga handler, lalu gambar JSX.
 * Efek samping: ping ke ekstensi (postMessage), POST /api/extension/token, POST /api/extension/revoke-all, menulis waktu habis
 * token ke localStorage, menyalin ke clipboard.
 * Kalau diubah: kartu ini TIDAK menyentuh data lamaran; hanya soal sambungan ekstensi.
 */
/**
 * Panel pengaturan untuk menghubungkan Ekstensi Browser Chrome/Edge Applify menggunakan token pendek scoped
 * (`extension:apply`) tanpa menyimpan kata sandi atau cookie portal pihak ketiga di server Applify.
 */
export function ExtensionConnectCard() {
  // user = pengguna login (atau null). Dipakai hanya untuk userId yang dicatat saat ekstensi mengirim ack (user?.id ?? "" = kosong bila null).
  const { user } = useAuth();
  // ---- State kartu (bentuk: const [nilai, setNilai] = useState(awal)) ----
  // loading      : tombol Hubungkan sedang memproses.
  const [loading, setLoading] = useState(false);
  // revoking     : tombol "Putuskan semua perangkat" sedang memproses.
  const [revoking, setRevoking] = useState(false);
  // notice       : pesan sukses hijau (mis. sesudah mencabut token). "" = tidak tampil.
  const [notice, setNotice] = useState("");
  // error        : pesan galat merah. "" = tidak tampil.
  const [error, setError] = useState("");
  // issued       : token yang sedang ditampilkan untuk salin-tempel, atau null. `useState<A | null>` = generics: menyebut tipe nilai state.
  //                Hanya terisi bila jalur otomatis gagal; hanya hidup di memori komponen.
  const [issued, setIssued] = useState<ExtensionTokenState | null>(null);
  // copiedToken  : tombol Salin baru saja berhasil (label "Tersalin" 2 detik).
  const [copiedToken, setCopiedToken] = useState(false);
  // (copyFailed: bila true, kotak input berisi token utuh ditampilkan supaya pengguna bisa memilih dan menyalin sendiri.)
  // Peramban menolak menyalin otomatis (halaman non-HTTPS, izin ditolak): token tampil utuh di kotak yang bisa dipilih.
  const [copyFailed, setCopyFailed] = useState(false);
  // linked       : ekstensi terdeteksi tersambung (ping atau ack sukses). Mengubah label tombol menjadi "Hubungkan Ulang".
  // UAT-048: ekstensi menjawab ack lewat jembatan (tanpa salin tempel). `manualReason` terisi bila ekstensi tidak menjawab.
  const [linked, setLinked] = useState(false);
  // manualReason : alasan jalur manual: "no_extension" (tidak menjawab) atau "rejected" (ekstensi menolak); null = tidak ada.
  const [manualReason, setManualReason] = useState<"no_extension" | "rejected" | null>(null);

  /**
   * Effect saat kartu pertama tampil (dependensi [] = sekali): ping ekstensi TANPA token untuk menandai "sudah tersambung".
   *
   * Langkah: (1) mode mock (VITE_MOCK_MODE) keluar, tidak ada ekstensi; (2) `alive = true`; (3) pingExtension() mengembalikan
   * { present, connected, version }; (4) bila komponen masih hidup, ekstensi ada, ekstensi sudah punya token, dan waktu habis token
   * di browser ini tidak ada atau masih di depan, setLinked(true); (5) cleanup: alive = false.
   *
   * `void` di depan pemanggilan Promise = sengaja tidak ditunggu. `.then(...)` = penerus Promise (padanan `await` versi lama).
   * Kalau diubah: menghapus syarat `expiresAt > Date.now()` membuat token yang sudah habis tetap ditandai tersambung.
   */
  // Ekstensi yang sudah tersambung ditandai begitu halaman dibuka (ping tanpa token), supaya pengguna tidak menekan tombol percuma.
  useEffect(() => {
    if (import.meta.env.VITE_MOCK_MODE === "true") return;
    // Penanda "komponen masih terpasang". Cleanup di bawah mengubahnya jadi false agar jawaban ping yang terlambat tidak memanggil setLinked pada komponen mati.
    let alive = true;
    void pingExtension().then((p) => {
      // expiresAt = waktu habis token (ms) dari localStorage, atau null. Null diterima (artinya tidak diketahui, bukan "sudah habis").
      // Token yang tersimpan di ekstensi dan sudah habis menurut waktu habis di browser ini tidak ditandai tersambung.
      const expiresAt = readStoredExtensionTokenExpiry();
      // Kondisi gabungan dengan &&: komponen hidup, ekstensi ada (present), ekstensi punya token (connected), dan token belum habis menurut waktu di browser ini.
      if (alive && p.present && p.connected && (expiresAt === null || expiresAt > Date.now())) setLinked(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  /**
   * Handler tombol "Hubungkan Ekstensi Chrome/Edge" (juga "Hubungkan Ulang" dan "Buat Ulang Token").
   *
   * Langkah: (1) loading true dan reset semua state tampilan (error, notice, issued, linked, ...); (2) `mint` = fungsi pembuat token
   * (POST /api/extension/token dengan ttl 8 jam); (3) connectExtension(browserLinkDeps(userId, mint)) membuat token, mencatat waktu habis,
   * lalu mengirim token ke ekstensi lewat postMessage dan menunggu ack ~3 detik; (4) tiga hasil: "connected" -> setLinked(true);
   * "manual" -> simpan token di state `issued` + alasan untuk jalur salin-tempel; "mint_failed" -> tampilkan galat dari describeApiError;
   * (5) loading false.
   *
   * Catatan: tidak ada try/catch di sini karena connectExtension tidak melempar (galat pembuatan token dikembalikan sebagai status
   * "mint_failed"). Penjaga satu-proses di connectExtension membuat klik ganda menerima hasil yang sama.
   *
   * Kalau diubah: bila setIssued(null) di awal dihapus, token lama tetap tampil saat proses baru berjalan; bila `scope: "extension:apply"`
   * diubah, hanya label tampilan yang berubah (cakupan sebenarnya ditentukan server).
   */
  // STATUS UAT-048: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/extensionLink.test.ts) | E2E BELUM
  // Tombol Hubungkan: buat token lalu titipkan ke ekstensi lewat jembatan. Salin tempel hanya bila ekstensi tidak menjawab.
  const handleGenerate = async () => {
    setLoading(true);
    setError("");
    setNotice("");
    setCopiedToken(false);
    setCopyFailed(false);
    setManualReason(null);
    setIssued(null);
    setLinked(false);
    // `mint` = fungsi yang meminta token ke backend; dibungkus supaya connectExtension bisa memanggilnya sendiri. Token berlaku EXTENSION_TOKEN_TTL_SECONDS (8 jam).
    const mint = () => automationApi.createExtensionToken(EXTENSION_TOKEN_TTL_SECONDS);
    // outcome = { status: "connected" | "manual" | "mint_failed", ... } (tipe gabungan terdiskriminasi: cek `status` dulu, baru properti lain aman dibaca).
    const outcome = await connectExtension(browserLinkDeps(user?.id ?? "", mint));
    if (outcome.status === "connected") {
      setLinked(true);
    // Ekstensi tidak menjawab/menolak: token dititip ke state untuk jalur salin-tempel (bukan localStorage).
    } else if (outcome.status === "manual") {
      // Token hanya hidup di state komponen ini (tidak di localStorage), untuk jalur salin tempel.
      setIssued({ token: outcome.token, expiresAt: outcome.expiresAt, scope: "extension:apply" });
      setManualReason(outcome.reason);
    // status "mint_failed": pembuatan token gagal (jaringan, 401, 5xx); outcome.error berisi galat aslinya.
    } else {
      setError(
        describeApiError(
          outcome.error,
          "Token ekstensi belum bisa dibuat. Periksa koneksi internetmu lalu tekan tombol hubungkan lagi. Pengaturan dan token lamamu tidak hilang.",
        ),
      );
    }
    setLoading(false);
  };

  /**
   * Handler tombol "Putuskan semua perangkat": mencabut semua token ekstensi lama milik pengguna.
   *
   * Langkah: revoking true, kosongkan error/notice -> revokeAllExtensionTokens() (POST /api/extension/revoke-all) -> bersihkan
   * state token (issued, linked, manualReason) -> rememberExtensionTokenExpiry(sekarang) menandai token lama sudah tidak berlaku
   * di browser ini -> notice hijau. Galat -> describeApiError. `finally` selalu mematikan revoking.
   * Kalau diubah: bila baris rememberExtensionTokenExpiry dihapus, kartu lain di browser ini masih menyangka token lama berlaku.
   */
  const handleRevokeAll = async () => {
    setRevoking(true);
    setError("");
    setNotice("");
    try {
      // Server mencabut semua token lama (jawabannya { revoked, minTokenVersion }: versi minimum token dinaikkan sehingga token versi lama ditolak).
      await automationApi.revokeAllExtensionTokens();
      setIssued(null);
      setLinked(false);
      setManualReason(null);
      // Token lama tidak berlaku lagi sejak sekarang.
      rememberExtensionTokenExpiry(new Date().toISOString());
      setNotice("Semua token ekstensi lama telah dicabut. Perangkat lama harus terhubung ulang dengan token baru.");
    } catch (err) {
      setError(
        describeApiError(
          err,
          "Token ekstensi lama belum bisa dicabut. Periksa koneksi internetmu lalu coba lagi. Pengaturan perangkatmu belum berubah.",
        ),
      );
    // `finally` jalan di kedua jalur (sukses dan galat) sehingga tombol tidak tersangkut dalam keadaan memproses.
    } finally {
      setRevoking(false);
    }
  };

  /**
   * Menyalin token ke clipboard. `if (!text) return;` menolak teks kosong. copyToClipboard (src/lib/extensionConnect.ts) mengembalikan true/false
   * (false bila clipboard tidak ada, halaman non-HTTPS, atau izin ditolak). Hasilnya mengatur dua state: copyFailed (menampilkan kotak input untuk salin
   * manual) dan copiedToken (label "Tersalin"). Label kembali setelah 2000 ms lewat setTimeout.
   * `typeof navigator === "undefined" ? null : navigator` = aman bila kode dijalankan di lingkungan tanpa browser (mis. tes).
   */
  // Alamat server sudah tertanam di ekstensi, jadi pengguna hanya menyalin token.
  const copyToken = async (text: string) => {
    if (!text) return;
    const ok = await copyToClipboard(text, typeof navigator === "undefined" ? null : navigator);
    setCopyFailed(!ok);
    setCopiedToken(ok);
    if (ok) setTimeout(() => setCopiedToken(false), 2000);
  };

  // ---- Struktur JSX di bawah ----
  // <div> pembungkus berisi, berurutan:
  //   1. Kotak panduan pasang: paragraf pengantar, daftar langkah EXTENSION_INSTALL_STEPS (`.map` = @foreach, `key={step}` wajib unik; baris
  //      pertama diberi tombol unduh zip dan tautan panduan, `index === 0 && (...)`), lalu kotak "Cara pasang dari zip".
  //   2. notice (hijau), error (merah), status terhubung (hijau, bila linked dan tidak ada issued), pesan alasan manual (kuning).
  //   3. Cabang `issued ? <kotak token> : null`: judul + keterangan waktu habis, token tersamar di <code>, tombol Salin, kotak input cadangan
  //      bila copyFailed (onFocus/onClick memilih seluruh teks), peringatan jangan menempel token di sembarang tempat.
  //   4. Dua tombol: Hubungkan (disabled saat loading/revoking; label berubah menurut issued dan linked) dan Putuskan semua perangkat.
  // Pola JSX: `{kondisi && <X/>}` = tampilkan X hanya bila kondisi benar (@if); `{a ? <A/> : <B/>}` = if/else; kelas seperti "px-3 py-2" adalah
  // utilitas Tailwind CSS (gaya langsung di atribut class).
  return (
    <div className="mt-4 space-y-3">
      <div className="rounded-xl border border-black/[8%] bg-[#F7F6F2] p-3 text-xs text-muted-foreground space-y-1.5">
        <p className="font-medium text-[#16150F]">
          Untuk portal yang butuh masuk akun pelamar (JobStreet, Glints, Kalibrr, Dealls, Workday):
        </p>
        <p>
          Ekstensi berjalan khusus laptop (Chrome atau Edge) dan tidak bisa dipasang di HP. Sesudah kamu menyetujui, ekstensi mengisi formulir di tabmu lalu mengirimnya. Bila situs menampilkan CAPTCHA atau ada kolom wajib yang belum terjawab, ekstensi berhenti; kamu menyelesaikannya lalu menekan Kirim Sekarang di panel ekstensi. Kata sandi dan cookie portal tetap tinggal di browser-mu, dan setiap lamaran tetap meminta persetujuan di Applify. Lowongan LinkedIn tetap harus dilamar manual.
        </p>
        <ol data-testid="extension-install-steps" className="list-decimal space-y-0.5 pl-4 pt-0.5">
          {EXTENSION_INSTALL_STEPS.map((step, index) => (
            <li key={step}>
              {step}
              {index === 0 && (
                <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <a
                    href={EXTENSION_DOWNLOAD_HREF}
                    download={EXTENSION_DOWNLOAD_FILENAME}
                    data-testid="extension-download-link"
                    className="min-h-10 px-3 rounded-lg bg-[#0A5BE0] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    {EXTENSION_DOWNLOAD_LABEL}
                  </a>
                  <span className="text-xs text-muted-foreground">Versi uji {EXTENSION_DOWNLOAD_VERSION}</span>
                  <a
                    href={EXTENSION_GUIDE_HREF}
                    className="font-semibold text-[#0A5BE0] underline underline-offset-2"
                  >
                    {EXTENSION_GUIDE_LINK_LABEL}
                  </a>
                </span>
              )}
            </li>
          ))}
        </ol>
        <div data-testid="extension-zip-steps" className="space-y-1 pt-1">
          <p className="font-medium text-[#16150F]">Cara pasang dari zip:</p>
          <ol className="list-decimal space-y-0.5 pl-4">
            {EXTENSION_ZIP_STEPS.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p data-testid="extension-zip-trouble">{EXTENSION_ZIP_TROUBLE}</p>
        </div>
      </div>

      {notice && (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
          {notice}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 flex items-start gap-2">
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {linked && !issued && (
        <div role="status" data-testid="extension-connected" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800 space-y-0.5">
          <p className="font-semibold">{EXTENSION_CONNECTED_TEXT}</p>
          <p>{EXTENSION_AUTO_RENEW_NOTE}</p>
        </div>
      )}

      {manualReason && (
        <div role="alert" data-testid="extension-not-reached" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          {manualReason === "rejected" ? EXTENSION_REJECTED_TEXT : EXTENSION_NOT_REACHED_TEXT}
        </div>
      )}

      {issued ? (
        <div className="rounded-xl border-2 border-[#0A5BE0]/30 bg-white p-3.5 space-y-2.5">
          <div className="space-y-0.5 text-xs">
            <p className="font-semibold text-[#16150F]">Token koneksi aktif</p>
            <p data-testid="extension-token-expiry" className="text-muted-foreground">{describeTokenExpiry(issued.expiresAt)}</p>
          </div>
          <div className="flex items-center gap-2">
            <code className="flex-1 rounded-lg bg-[#F5F5F5] px-2.5 py-2 text-xs font-mono truncate" title="Token koneksi ekstensi">
              {maskToken(issued.token)}
            </code>
            <button
              type="button"
              onClick={() => copyToken(issued.token)}
              className="min-h-10 px-3 rounded-lg bg-[#0A5BE0] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition"
            >
              {copiedToken ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
              {copiedToken ? "Tersalin" : "Salin Token"}
            </button>
          </div>
          {copyFailed && (
            <div role="status" data-testid="extension-token-fallback" className="space-y-1.5">
              <p className="text-xs text-amber-800 bg-amber-50 rounded-lg px-2.5 py-1.5">{EXTENSION_COPY_FAILED_TEXT}</p>
              <input
                type="text"
                readOnly
                value={issued.token}
                aria-label="Token koneksi ekstensi (pilih lalu salin)"
                onFocus={(e) => e.currentTarget.select()}
                onClick={(e) => e.currentTarget.select()}
                className="w-full rounded-lg border-2 border-black/[10%] bg-[#F5F5F5] px-2.5 py-2 text-xs font-mono"
              />
            </div>
          )}
          <p className="text-xs text-amber-800 bg-amber-50 rounded-lg px-2.5 py-1.5">{EXTENSION_TOKEN_PASTE_WARNING}</p>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleGenerate}
          disabled={loading || revoking}
          className="min-h-11 px-4 rounded-lg bg-[#0A5BE0] text-white text-sm font-semibold hover:opacity-90 transition disabled:opacity-60 inline-flex items-center gap-2"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <KeyRound className="h-4 w-4" aria-hidden="true" />}
          {issued ? "Buat Ulang Token Ekstensi Chrome/Edge" : linked ? "Hubungkan Ulang Ekstensi Chrome/Edge" : "Hubungkan Ekstensi Chrome/Edge"}
        </button>
        <button
          type="button"
          onClick={handleRevokeAll}
          disabled={loading || revoking}
          className="min-h-11 px-4 rounded-lg border-2 border-red-200 text-red-700 text-sm font-semibold hover:bg-red-50 transition disabled:opacity-60 inline-flex items-center gap-2"
        >
          {revoking ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          Putuskan semua perangkat
        </button>
      </div>
    </div>
  );
}

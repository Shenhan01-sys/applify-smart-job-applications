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
  EXTENSION_COPY_FAILED_TEXT, // teks kalimat yang ditampilkan bila menyalin otomatis gagal (clipboard ditolak)
  EXTENSION_DOWNLOAD_FILENAME, // nama berkas untuk atribut download pada tautan zip (string biasa, bukan berkas sungguhan)
  EXTENSION_DOWNLOAD_HREF, // alamat berkas zip ekstensi di folder public/downloads (disajikan statis oleh hosting, bukan oleh backend)
  EXTENSION_DOWNLOAD_LABEL, // label tombol unduh: "Unduh ekstensi (zip)"
  EXTENSION_DOWNLOAD_VERSION, // nomor versi uji yang ditampilkan di samping tombol unduh ("Versi uji 0.x.y")
  EXTENSION_GUIDE_HREF, // tujuan tautan panduan: halaman /bantuan bagian ekstensi
  EXTENSION_GUIDE_LINK_LABEL, // tulisan tautan panduan pasang ekstensi
  EXTENSION_INSTALL_STEPS, // tiga langkah pasang (array string); dipetakan jadi <li> di daftar bernomor
  EXTENSION_ZIP_STEPS, // langkah pasang dari berkas zip (Load unpacked di halaman ekstensi browser)
  EXTENSION_ZIP_TROUBLE, // teks bantuan bila browser menolak memuat folder ekstensi
  EXTENSION_TOKEN_PASTE_WARNING, // peringatan agar token tidak ditempel di sembarang tempat
  EXTENSION_TOKEN_TTL_SECONDS, // umur token dalam detik (8 jam = 28800); dipakai saat meminta token ke backend
  copyToClipboard, // fungsi penyalin teks ke clipboard; mengembalikan true/false, tidak melempar galat
  describeTokenExpiry, // fungsi pengubah waktu habis token (ISO 8601) menjadi kalimat biasa
// Akhir impor dari "@/lib/extensionConnect".
} from "@/lib/extensionConnect";
// Penyimpan metadata waktu habis token di localStorage (kunci milik aplikasi): hanya WAKTU, bukan token. read... mengembalikan ms atau null.
import { readStoredExtensionTokenExpiry, rememberExtensionTokenExpiry } from "@/lib/extensionWaitReason";
// Dari src/lib/extensionLink.ts (jembatan halaman <-> ekstensi lewat window.postMessage):
//  - connectExtension(deps) : buat token lalu titipkan ke ekstensi; hasil { status: "connected" | "manual" | "mint_failed" }.
//  - pingExtension()        : tanya apakah ekstensi ada dan sudah punya token, tanpa mengirim token.
//  - browserLinkDeps(...)   : menyusun dependensi nyata (window, localStorage, pembuat token) untuk connectExtension.
//  - EXTENSION_*_TEXT       : teks status (terhubung, tidak terjangkau, ditolak, catatan pembaruan otomatis).
import {
  EXTENSION_AUTO_RENEW_NOTE, // catatan: sambungan diperbarui otomatis selama Applify terbuka
  EXTENSION_CONNECTED_TEXT, // kalimat status "Ekstensi tersambung."
  EXTENSION_NOT_REACHED_TEXT, // kalimat bila ekstensi tidak menjawab (bukan Chrome/Edge laptop, belum terpasang, atau tab belum dimuat ulang)
  EXTENSION_REJECTED_TEXT, // kalimat bila ekstensi menolak token yang dititipkan
  browserLinkDeps, // penyusun dependensi nyata (window, penyimpanan, pembuat token) untuk connectExtension
  connectExtension, // fungsi utama: buat token, titipkan ke ekstensi lewat jembatan, kembalikan status
  pingExtension, // fungsi tanya-ada-tidaknya ekstensi tanpa mengirim token
// Akhir impor dari "@/lib/extensionLink".
} from "@/lib/extensionLink";
// lucide-react = pustaka ikon SVG; tiap ikon adalah komponen (Check/Copy = salin, Download = unduh zip, KeyRound = kunci,
// Loader2 = spinner, ShieldAlert = galat).
import { Check, Copy, Download, KeyRound, Loader2, ShieldAlert } from "lucide-react";

/**
 * Bentuk token yang sedang ditampilkan untuk jalur salin-tempel. `interface` = fitur TypeScript untuk mendeskripsikan bentuk objek,
 * dicek saat build. token = string token; expiresAt = waktu habis (ISO 8601); scope = cakupan izin ("extension:apply").
 */
interface ExtensionTokenState {
  token: string; // string token lengkap; hanya hidup di state, tidak pernah ditulis ke localStorage
  expiresAt: string; // waktu habis token, format ISO 8601, dipakai describeTokenExpiry
  scope: string; // cakupan izin; di sini hanya label tampilan (cakupan sebenarnya ditentukan server)
}

/**
 * Menyamarkan token untuk tampilan: token yang lebih dari 24 karakter ditampilkan 16 karakter pertama + "..." + 8 karakter terakhir.
 * `slice(0, 16)` = potong dari awal; `slice(-8)` = 8 karakter dari belakang. Token yang pendek ditampilkan apa adanya.
 * Hanya untuk tampilan: tombol Salin menyalin token LENGKAP (issued.token), bukan hasil fungsi ini.
 * Kalau diubah: mengganti angka 24 mengubah kapan penyamaran berlaku; fungsi ini tidak memengaruhi keamanan token yang tersimpan.
 */
const maskToken = (token: string) =>
  token.length > 24 ? `${token.slice(0, 16)}...${token.slice(-8)}` : token; // ternary: token panjang disamarkan, token pendek apa adanya; hanya untuk tampilan, bukan keamanan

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
    if (import.meta.env.VITE_MOCK_MODE === "true") return; // mode contoh (mock): tidak ada ekstensi sungguhan, jadi keluar tanpa ping
    // Penanda "komponen masih terpasang". Cleanup di bawah mengubahnya jadi false agar jawaban ping yang terlambat tidak memanggil setLinked pada komponen mati.
    let alive = true;
    void pingExtension().then((p) => { // kirim ping lewat window.postMessage; hasilnya { present, connected, version }
      // expiresAt = waktu habis token (ms) dari localStorage, atau null. Null diterima (artinya tidak diketahui, bukan "sudah habis").
      // Token yang tersimpan di ekstensi dan sudah habis menurut waktu habis di browser ini tidak ditandai tersambung.
      const expiresAt = readStoredExtensionTokenExpiry();
      // Kondisi gabungan dengan &&: komponen hidup, ekstensi ada (present), ekstensi punya token (connected), dan token belum habis menurut waktu di browser ini.
      if (alive && p.present && p.connected && (expiresAt === null || expiresAt > Date.now())) setLinked(true);
    });
    return () => { // fungsi pembersih: React memanggilnya saat komponen dilepas dari layar
      alive = false; // penanda mati, supaya jawaban ping yang terlambat tidak memanggil setLinked pada komponen yang sudah dilepas
    };
  // Dependensi efek []: efek dijalankan ulang bila nilainya berubah.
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
    setLoading(true); // tombol dinonaktifkan dan spinner tampil selama proses berjalan
    setError(""); // hapus pesan galat sisa percobaan sebelumnya
    setNotice(""); // hapus pesan sukses sisa percobaan sebelumnya
    setCopiedToken(false); // label tombol Salin kembali ke "Salin Token"
    setCopyFailed(false); // sembunyikan kotak input cadangan salin manual
    setManualReason(null); // hapus alasan jalur manual dari percobaan sebelumnya
    setIssued(null); // buang token lama dari layar sebelum token baru dibuat (token baru tidak pernah ikut tampil bila sambungan otomatis berhasil)
    setLinked(false); // status tersambung ditentukan ulang dari hasil percobaan ini
    // `mint` = fungsi yang meminta token ke backend; dibungkus supaya connectExtension bisa memanggilnya sendiri. Token berlaku EXTENSION_TOKEN_TTL_SECONDS (8 jam).
    const mint = () => automationApi.createExtensionToken(EXTENSION_TOKEN_TTL_SECONDS);
    // outcome = { status: "connected" | "manual" | "mint_failed", ... } (tipe gabungan terdiskriminasi: cek `status` dulu, baru properti lain aman dibaca).
    const outcome = await connectExtension(browserLinkDeps(user?.id ?? "", mint));
    if (outcome.status === "connected") { // jalur utama: token sudah dititipkan ke ekstensi lewat jembatan dan ekstensi mengonfirmasi (ack)
      setLinked(true); // tampilkan kotak hijau "Ekstensi tersambung"; token sendiri tidak pernah muncul di layar
    // Ekstensi tidak menjawab/menolak: token dititip ke state untuk jalur salin-tempel (bukan localStorage).
    } else if (outcome.status === "manual") {
      // Token hanya hidup di state komponen ini (tidak di localStorage), untuk jalur salin tempel.
      setIssued({ token: outcome.token, expiresAt: outcome.expiresAt, scope: "extension:apply" });
      setManualReason(outcome.reason); // simpan alasan: ekstensi tidak menjawab (no_extension) atau menolak (rejected)
    // status "mint_failed": pembuatan token gagal (jaringan, 401, 5xx); outcome.error berisi galat aslinya.
    } else {
      setError( // galat pembuatan token: tampilkan pesan Indonesia yang aman, bukan teks mentah server
        describeApiError( // describeApiError mengubah objek galat (jaringan, 401, 5xx) menjadi kalimat; argumen kedua dipakai bila galatnya tidak dikenali
          outcome.error, // objek galat asli dari backend (apiFetch)
          "Token ekstensi belum bisa dibuat. Periksa koneksi internetmu lalu tekan tombol hubungkan lagi. Pengaturan dan token lamamu tidak hilang.", // kalimat cadangan: menyebut apa yang terjadi, apa yang bisa dilakukan, dan bahwa data lama aman
        ),
      );
    }
    setLoading(false); // proses selesai pada ketiga jalur (tersambung, manual, galat): tombol aktif lagi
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
    setRevoking(true); // tombol dinonaktifkan selama pencabutan berjalan
    setError(""); // hapus galat lama
    setNotice(""); // hapus pesan sukses lama
    try { // try/catch/finally dipakai karena revokeAll memanggil jaringan dan bisa melempar galat
      // Server mencabut semua token lama (jawabannya { revoked, minTokenVersion }: versi minimum token dinaikkan sehingga token versi lama ditolak).
      await automationApi.revokeAllExtensionTokens();
      setIssued(null); // buang token yang tampil di layar (sudah dicabut di server)
      setLinked(false); // tandai tidak tersambung lagi
      setManualReason(null); // hapus pesan alasan manual
      // Token lama tidak berlaku lagi sejak sekarang.
      rememberExtensionTokenExpiry(new Date().toISOString());
      setNotice("Semua token ekstensi lama telah dicabut. Perangkat lama harus terhubung ulang dengan token baru."); // pesan hijau: perangkat lama harus terhubung ulang dengan token baru
    } catch (err) { // jalur galat: backend tidak terjangkau atau menolak
      setError( // tampilkan pesan galat yang aman
        describeApiError( // describeApiError(galat, kalimat cadangan)
          err, // objek galat yang ditangkap
          "Token ekstensi lama belum bisa dicabut. Periksa koneksi internetmu lalu coba lagi. Pengaturan perangkatmu belum berubah.", // kalimat cadangan: menyebut bahwa pengaturan perangkat belum berubah
        ),
      );
    // `finally` jalan di kedua jalur (sukses dan galat) sehingga tombol tidak tersangkut dalam keadaan memproses.
    } finally {
      setRevoking(false); // tombol aktif lagi, di sukses maupun galat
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
    if (!text) return; // teks kosong ditolak diam-diam (tidak ada yang disalin)
    const ok = await copyToClipboard(text, typeof navigator === "undefined" ? null : navigator); // true bila berhasil disalin, false bila clipboard tidak tersedia atau izin ditolak
    setCopyFailed(!ok); // bila gagal, tampilkan kotak input cadangan agar pengguna bisa memilih dan menyalin sendiri
    setCopiedToken(ok); // label tombol berubah jadi "Tersalin" saat berhasil
    if (ok) setTimeout(() => setCopiedToken(false), 2000); // kembalikan label ke "Salin Token" setelah 2000 ms (2 detik); tidak dibersihkan saat komponen dilepas, tetapi setState sesudahnya aman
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
    // Wadah (kelas Tailwind).
    <div className="mt-4 space-y-3">
      {/* Kotak panduan pasang (abu-abu): paragraf pengantar, daftar langkah dengan tombol unduh, lalu cara pasang dari zip. */}
      <div className="rounded-xl border border-black/[8%] bg-[#F7F6F2] p-3 text-xs text-muted-foreground space-y-1.5">
        {/* Judul kecil: portal mana yang butuh ekstensi (yang mengharuskan masuk akun pelamar). */}
        <p className="font-medium text-[#16150F]">
          {/* Judul: portal yang butuh masuk akun pelamar. */}
          Untuk portal yang butuh masuk akun pelamar (JobStreet, Glints, Kalibrr, Dealls, Workday):
        </p>
        {/* Penjelasan: ekstensi hanya untuk laptop, mengisi formulir di tab pengguna, berhenti bila ada CAPTCHA atau kolom wajib kosong, dan sandi/cookie portal tidak keluar dari browser. */}
        <p>
          {/* Penjelasan: ekstensi khusus laptop, mengisi formulir di tab pengguna. */}
          Ekstensi berjalan khusus laptop (Chrome atau Edge) dan tidak bisa dipasang di HP. Sesudah kamu menyetujui, ekstensi mengisi formulir di tabmu lalu mengirimnya. Bila situs menampilkan CAPTCHA atau ada kolom wajib yang belum terjawab, ekstensi berhenti; kamu menyelesaikannya lalu menekan Kirim Sekarang di panel ekstensi. Kata sandi dan cookie portal tetap tinggal di browser-mu, dan setiap lamaran tetap meminta persetujuan di Applify. Lowongan LinkedIn tetap harus dilamar manual.
        </p>
        {/* Daftar bernomor tiga langkah pasang. data-testid dipakai tes untuk menemukan elemen ini. */}
        <ol data-testid="extension-install-steps" className="list-decimal space-y-0.5 pl-4 pt-0.5">
          {/* map = perulangan (setara @foreach di Blade): satu li per langkah; key={step} dipakai React untuk melacak item, harus unik. */}
          {EXTENSION_INSTALL_STEPS.map((step, index) => (
            // Butir daftar (key unik untuk React).
            <li key={step}>
              {/* Teks langkah dari konstanta EXTENSION_INSTALL_STEPS. */}
              {step}
              {/* Hanya langkah pertama (index 0) yang memuat tombol unduh dan tautan panduan. */}
              {index === 0 && (
                // Teks sebaris (kelas Tailwind).
                <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  {/* Tautan unduh zip: atribut download membuat browser menyimpan berkas, bukan membukanya. */}
                  <a
                    // Tujuan tautan: EXTENSION_DOWNLOAD_HREF.
                    href={EXTENSION_DOWNLOAD_HREF}
                    // Nama berkas unduhan.
                    download={EXTENSION_DOWNLOAD_FILENAME}
                    // Penanda untuk tes otomatis.
                    data-testid="extension-download-link"
                    // Kelas tampilan (Tailwind CSS).
                    className="min-h-10 px-3 rounded-lg bg-[#0A5BE0] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition"
                  >
                    {/* Ikon unduh dan label tombol. */}
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    {/* Label tombol unduh. */}
                    {EXTENSION_DOWNLOAD_LABEL}
                  </a>
                  {/* Versi berkas uji yang diunduh. */}
                  <span className="text-xs text-muted-foreground">Versi uji {EXTENSION_DOWNLOAD_VERSION}</span>
                  {/* Tautan ke panduan pasang di halaman bantuan. */}
                  <a
                    // Tujuan tautan: EXTENSION_GUIDE_HREF.
                    href={EXTENSION_GUIDE_HREF}
                    // Kelas tampilan (Tailwind CSS).
                    className="font-semibold text-[#0A5BE0] underline underline-offset-2"
                  >
                    {/* Teks tautan panduan. */}
                    {EXTENSION_GUIDE_LINK_LABEL}
                  </a>
                </span>
              )}
            </li>
          ))}
        </ol>
        {/* Kotak cara pasang dari zip (langkah Load unpacked di browser). */}
        <div data-testid="extension-zip-steps" className="space-y-1 pt-1">
          {/* Judul kecil kotak zip. */}
          <p className="font-medium text-[#16150F]">Cara pasang dari zip:</p>
          {/* Daftar bernomor langkah dari zip. */}
          <ol className="list-decimal space-y-0.5 pl-4">
            {/* Perulangan atas EXTENSION_ZIP_STEPS. */}
            {EXTENSION_ZIP_STEPS.map((step) => (
              // Butir daftar (key unik untuk React).
              <li key={step}>{step}</li>
            ))}
          </ol>
          {/* Teks bantuan bila browser menolak memuat folder ekstensi. */}
          <p data-testid="extension-zip-trouble">{EXTENSION_ZIP_TROUBLE}</p>
        </div>
      </div>

      {/* Pesan sukses (hijau) hanya tampil bila notice terisi, yaitu setelah token dicabut. */}
      {notice && (
        // Wadah (pesan status (role status); kelas Tailwind).
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
          {/* Isi pesan sukses. */}
          {notice}
        </div>
      )}

      {/* Pesan galat (merah) hanya tampil bila error terisi. */}
      {error && (
        // Wadah (pesan galat atau peringatan (role alert); kelas Tailwind).
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 flex items-start gap-2">
          {/* Ikon peringatan; aria-hidden menyembunyikannya dari pembaca layar karena hanya hiasan. */}
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          {/* Teks galat. */}
          <span>{error}</span>
        </div>
      )}

      {/* Status tersambung (hijau): tampil bila linked benar dan tidak ada token di layar (jalur otomatis, token tidak ditampilkan). */}
      {linked && !issued && (
        // Wadah (pesan status (role status); penanda tes extension-connected; kelas Tailwind).
        <div role="status" data-testid="extension-connected" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800 space-y-0.5">
          {/* Kalimat status tersambung. */}
          <p className="font-semibold">{EXTENSION_CONNECTED_TEXT}</p>
          {/* Catatan: sambungan diperbarui otomatis selama Applify terbuka di browser ini. */}
          <p>{EXTENSION_AUTO_RENEW_NOTE}</p>
        </div>
      )}

      {/* Pesan kuning jalur manual: ekstensi tidak menjawab atau menolak, jadi pengguna diminta menyalin token sendiri. */}
      {manualReason && (
        // Wadah (pesan galat atau peringatan (role alert); penanda tes extension-not-reached; kelas Tailwind).
        <div role="alert" data-testid="extension-not-reached" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          {/* Teks pesan dipilih menurut alasan: ditolak atau tidak terjangkau. */}
          {manualReason === "rejected" ? EXTENSION_REJECTED_TEXT : EXTENSION_NOT_REACHED_TEXT}
        </div>
      )}

      {/* Cabang if/else: kotak token hanya tampil bila issued terisi (jalur manual); selain itu tidak menampilkan apa-apa. */}
      {issued ? (
        // Wadah (kelas Tailwind).
        <div className="rounded-xl border-2 border-[#0A5BE0]/30 bg-white p-3.5 space-y-2.5">
          {/* Judul kotak dan keterangan masa berlaku. */}
          <div className="space-y-0.5 text-xs">
            {/* Judul kotak token. */}
            <p className="font-semibold text-[#16150F]">Token koneksi aktif</p>
            {/* Kalimat masa berlaku dalam kata biasa, dibuat describeTokenExpiry dari expiresAt. */}
            <p data-testid="extension-token-expiry" className="text-muted-foreground">{describeTokenExpiry(issued.expiresAt)}</p>
          </div>
          {/* Baris berisi token tersamar dan tombol Salin. */}
          <div className="flex items-center gap-2">
            {/* Elemen code menampilkan token tersamar (16 karakter awal, 8 akhir); tombol Salin tetap menyalin token lengkap. */}
            <code className="flex-1 rounded-lg bg-[#F5F5F5] px-2.5 py-2 text-xs font-mono truncate" title="Token koneksi ekstensi">
              {/* Token tersamar (hasil maskToken). */}
              {maskToken(issued.token)}
            </code>
            {/* Tombol Salin Token: memanggil copyToken dengan token lengkap dari state. */}
            <button
              // Jenis button (bukan submit form).
              type="button"
              // Saat diklik: () => copyToken(issued.token).
              onClick={() => copyToken(issued.token)}
              // Kelas tampilan (Tailwind CSS).
              className="min-h-10 px-3 rounded-lg bg-[#0A5BE0] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition"
            >
              {/* Ikon centang saat sudah tersalin, ikon salin sebelumnya. */}
              {copiedToken ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
              {/* Label berubah dari "Salin Token" menjadi "Tersalin" selama 2 detik. */}
              {copiedToken ? "Tersalin" : "Salin Token"}
            </button>
          </div>
          {/* Kotak cadangan hanya tampil bila menyalin gagal. */}
          {copyFailed && (
            // Wadah (pesan status (role status); penanda tes extension-token-fallback; kelas Tailwind).
            <div role="status" data-testid="extension-token-fallback" className="space-y-1.5">
              {/* Penjelasan: salin otomatis gagal, silakan salin manual. */}
              <p className="text-xs text-amber-800 bg-amber-50 rounded-lg px-2.5 py-1.5">{EXTENSION_COPY_FAILED_TEXT}</p>
              {/* Input hanya-baca berisi token lengkap; dipilih seluruhnya saat difokus atau diklik agar mudah disalin dengan Ctrl+C. */}
              <input
                // Jenis input: text.
                type="text"
                // Hanya baca.
                // Nilai terkendali dari state: issued.token.
                readOnly
                value={issued.token}
                // Label untuk pembaca layar.
                aria-label="Token koneksi ekstensi (pilih lalu salin)"
                // Saat mendapat fokus: (e) => e.currentTarget.select().
                onFocus={(e) => e.currentTarget.select()}
                // Saat diklik: (e) => e.currentTarget.select().
                onClick={(e) => e.currentTarget.select()}
                // Kelas tampilan (Tailwind CSS).
                className="w-full rounded-lg border-2 border-black/[10%] bg-[#F5F5F5] px-2.5 py-2 text-xs font-mono"
              />
            </div>
          )}
          {/* Peringatan: token tidak boleh ditempel di sembarang tempat. */}
          <p className="text-xs text-amber-800 bg-amber-50 rounded-lg px-2.5 py-1.5">{EXTENSION_TOKEN_PASTE_WARNING}</p>
        </div>
      // Kalau tidak: tidak menggambar apa pun.
      ) : null}

      {/* Baris dua tombol aksi. */}
      <div className="flex flex-wrap gap-2">
        {/* Tombol Hubungkan: menjalankan handleGenerate; nonaktif selama membuat atau mencabut token. */}
        <button
          // Jenis button (bukan submit form).
          type="button"
          // Saat diklik: handleGenerate.
          onClick={handleGenerate}
          // Mati bila: loading || revoking.
          disabled={loading || revoking}
          // Kelas tampilan (Tailwind CSS).
          className="min-h-11 px-4 rounded-lg bg-[#0A5BE0] text-white text-sm font-semibold hover:opacity-90 transition disabled:opacity-60 inline-flex items-center gap-2"
        >
          {/* Spinner saat proses, ikon kunci saat diam. */}
          {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <KeyRound className="h-4 w-4" aria-hidden="true" />}
          {/* Label menurut keadaan: ada token di layar (Buat Ulang), sudah tersambung (Hubungkan Ulang), atau pertama kali (Hubungkan). */}
          {issued ? "Buat Ulang Token Ekstensi Chrome/Edge" : linked ? "Hubungkan Ulang Ekstensi Chrome/Edge" : "Hubungkan Ekstensi Chrome/Edge"}
        </button>
        {/* Tombol Putuskan semua perangkat: menjalankan handleRevokeAll (mencabut semua token ekstensi milik akun). */}
        <button
          // Jenis button (bukan submit form).
          type="button"
          // Saat diklik: handleRevokeAll.
          onClick={handleRevokeAll}
          // Mati bila: loading || revoking.
          disabled={loading || revoking}
          // Kelas tampilan (Tailwind CSS).
          className="min-h-11 px-4 rounded-lg border-2 border-red-200 text-red-700 text-sm font-semibold hover:bg-red-50 transition disabled:opacity-60 inline-flex items-center gap-2"
        >
          {/* Spinner hanya saat pencabutan berjalan. */}
          {revoking ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          {/* Label tombol pencabutan. */}
          Putuskan semua perangkat
        </button>
      </div>
    </div>
  );
}

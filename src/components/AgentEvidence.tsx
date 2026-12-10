/*
 * AgentEvidence.tsx - blok "Bukti dari agen" (atau "Catatan percobaan lama"): tangkapan layar formulir, daftar isian, waktu percobaan.
 *
 * PERAN
 * Memperlihatkan jejak apa yang dikerjakan agen pada satu percobaan: tombol untuk membuka tangkapan layar (formulir yang
 * diisi, dan halaman sesudah kirim bila ada), daftar lipat isian yang diisi agen, serta waktu percobaannya. Komponen ini HANYA
 * MEMBACA. Ia tidak mengirim, mengubah, atau menghapus apa pun. Tanpa bukti sama sekali (tanpa gambar dan tanpa isian) ia tidak
 * menggambar apa-apa (return null).
 *
 * ANALOGI LARAVEL
 * Mirip partial Blade `partials/evidence.blade.php` yang menerima `$screenshots` dan `$filledFields`. Bedanya, gambar disimpan di
 * bucket privat Supabase Storage; seperti `Storage::temporaryUrl()` di Laravel (S3 pre-signed URL), tautan sementara dibuat tepat
 * saat tombol ditekan, bukan disimpan permanen.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipanggil oleh: src/components/AgentApplyStatus.tsx (kartu di /approvals) dan src/routes/applications.tsx (detail lamaran,
 *   satu kali biasa dan satu kali dengan prop `stale` untuk percobaan lama).
 * - Memanggil: signAgentScreenshot (src/services/agentScreenshotService.ts) untuk membuat tautan bertanda tangan;
 *   fieldValueText, formatAttemptTime, SCREENSHOT_LOAD_FAILED_TEXT dari src/lib/agentEvidence.ts.
 * - Data asalnya: worker/ekstensi menulis tangkapan layar ke Storage dan daftar isian ke log percobaan; halaman memuatnya dan
 *   mengoper lewat props.
 *
 * DAFTAR ISI FILE
 * - ShotKind, SHOT_BUTTON, SHOT_TITLE, SHOT_ALT : jenis gambar ("filled" | "after") beserta teks tombol, judul dialog, dan alt gambar.
 * - Props           : bentuk props komponen.
 * - AgentEvidence   : komponen utama (default export).
 *   - open : fungsi (di dalam komponen) yang membuat tautan lalu membuka dialog gambar.
 *
 * KONSEP REACT YANG MUNCUL DI FILE INI
 * - useState : state lokal; mengubahnya memicu render ulang.
 * - useEffect: kode yang jalan sesudah tampil; fungsi yang di-return jadi pembersih saat komponen dicopot.
 * - useRef   : kotak penyimpan nilai (`.current`) yang bertahan antar render dan TIDAK memicu render ulang bila diubah.
 * - Dialog   : jendela modal (shadcn/ui di atas Radix Dialog) - fokus terkunci dan Esc menutup.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa gambar tidak langsung diambil dari URL yang tersimpan di database?"
 *    Jawab: bucket `agent-screenshots` privat. Tautan dibuat di browser dengan sesi pengguna (aturan RLS storage hanya
 *    mengizinkan folder milik user itu) dan berlaku 3600 detik. Tautan yang ditulis worker kedaluwarsa 7 hari dan hanya
 *    dipakai sebagai cadangan (lihat src/services/agentScreenshotService.ts).
 * 2. "Untuk apa `alive` (useRef)?"
 *    Jawab: membuat tautan itu asinkron. Bila pengguna menutup kartu sebelum selesai, memanggil setState pada komponen yang
 *    sudah dicopot adalah sisa pekerjaan yang tidak berguna. `alive.current` bernilai false sesudah unmount sehingga hasilnya dibuang.
 * 3. "Kenapa `return null` ditaruh sesudah semua hook?"
 *    Jawab: aturan hook React, semua hook harus dipanggil dalam urutan yang sama tiap render. Return bersyarat sebelum hook
 *    akan mengubah jumlah hook yang dipanggil.
 * 4. "Apa arti prop `stale`?"
 *    Jawab: percobaan lama yang bukan sumber lamaran terkirim; judulnya diganti agar pengguna tidak mengira agen yang mengirim.
 */

// Hook React. useState = state lokal; useEffect = efek sesudah tampil + pembersihan; useRef = penyimpan nilai yang tidak memicu render ulang (di sini penanda `alive`).
import { useEffect, useRef, useState } from "react";
// lucide-react = pustaka ikon SVG (tiap nama = komponen). `Image as ImageIcon` mengganti nama impor agar tidak bentrok dengan kelas bawaan browser bernama Image.
import { ChevronDown, ExternalLink, Image as ImageIcon, Loader2 } from "lucide-react";
// Dialog (shadcn/ui, di atas Radix Dialog) = jendela modal berisi gambar tangkapan layar; mengurus fokus, tombol Esc, dan aksesibilitas.
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
// Helper murni dari src/lib/agentEvidence.ts:
// - SCREENSHOT_LOAD_FAILED_TEXT : teks bila gambar gagal dimuat.
// - fieldValueText              : teks nilai satu isian; bila nilainya kosong dijelaskan lewat jenisnya ("dicentang", "berkas diunggah", "dipilih", "tidak dicatat").
// - formatAttemptTime           : mengubah ISO time menjadi teks waktu yang terbaca.
// - `type AgentFilledField`, `type AgentScreenshots` : tipe TypeScript (hilang saat dikompilasi).
import {
  SCREENSHOT_LOAD_FAILED_TEXT, // pesan bila tangkapan layar gagal dimuat
  fieldValueText, // mengubah satu isian agen menjadi teks tampil
  formatAttemptTime, // memformat waktu percobaan agen
  type AgentFilledField, // tipe satu isian yang diisi agen
  type AgentScreenshots, // tipe rujukan tangkapan layar (filled dan after)
// Sumber impor: tipe dan fungsi dari lib agentEvidence.
} from "@/lib/agentEvidence";
// Membuat tautan bertanda tangan (signed URL, sementara) ke gambar di bucket privat. Mengembalikan {url, fallback} atau {error}; tidak pernah melempar galat.
import { signAgentScreenshot } from "@/services/agentScreenshotService";

/**
 * Dua jenis tangkapan layar yang dikenal: "filled" = formulir sesudah diisi agen, "after" = halaman sesudah tombol kirim ditekan.
 * Tipe union literal: kompilator hanya menerima dua nilai ini, sehingga `SHOT_BUTTON[kind]` dkk. tidak mungkin salah kunci.
 */
type ShotKind = "filled" | "after";

// Tiga kamus Record<ShotKind, string> berikut memetakan jenis gambar ke teks: label tombol (SHOT_BUTTON), judul dialog (SHOT_TITLE), dan teks alternatif gambar
// untuk pembaca layar (SHOT_ALT). `Record<ShotKind, string>` mewajibkan kedua kunci ada; menambah jenis ketiga di ShotKind memaksa ketiganya diperbarui.
const SHOT_BUTTON: Record<ShotKind, string> = {
  filled: "Lihat formulir yang diisi agen", // teks tombol untuk tangkapan layar formulir terisi
  after: "Lihat halaman setelah kirim", // teks tombol untuk tangkapan layar setelah kirim
};
// Judul dialog per jenis tangkapan layar (Record = kamus kunci ke teks, seperti array asosiatif PHP).
const SHOT_TITLE: Record<ShotKind, string> = {
  filled: "Formulir yang diisi agen", // judul dialog formulir terisi
  after: "Halaman setelah kirim", // judul dialog setelah kirim
};
// Teks alternatif gambar per jenis (untuk pembaca layar).
const SHOT_ALT: Record<ShotKind, string> = {
  filled: "Tangkapan layar formulir lowongan yang diisi agen", // teks alternatif gambar formulir terisi (untuk pembaca layar)
  after: "Tangkapan layar halaman lowongan setelah agen menekan kirim", // teks alternatif gambar setelah kirim
};

/**
 * Bentuk props AgentEvidence. Semua opsional (tanda `?`) karena komponen boleh dipanggil tanpa data dan akan menggambar apa pun yang ada.
 */
interface Props {
  // Referensi tangkapan layar: {filled: {path, url} | null, after: {path, url} | null}. `path` = lokasi objek di bucket, `url` = tautan cadangan tulisan worker (boleh null).
  screenshots?: AgentScreenshots | null;
  // Daftar isian yang diisi agen: tiap butir punya label pertanyaan dan nilai (lihat AgentFilledField di src/lib/agentEvidence.ts).
  filledFields?: AgentFilledField[];
  /** application_logs.created_at percobaan itu */
  loggedAt?: string | null;
  /** Tulisan di halaman konfirmasi yang dikenali worker; ditampilkan bila diberikan. */
  confirmationPhrase?: string | null;
  /**
   * Percobaan lama yang bukan sumber lamaran terkirim (lib/staleAttempt.ts): judulnya tidak boleh "Bukti dari agen",
   * supaya pengguna tidak mengira agen yang mengirim.
   */
  stale?: boolean;
}

/**
 * Blok bukti dari satu percobaan agen (komponen utama file ini). Penjelasan umum ada di JSDoc sebelumnya; di sini rincian teknis.
 *
 * @param screenshots        referensi gambar (opsional).
 * @param filledFields       daftar isian (opsional, bawaan array kosong).
 * @param loggedAt           waktu percobaan (ISO) untuk label "Percobaan agen: ...".
 * @param confirmationPhrase teks di halaman konfirmasi yang dikenali worker; ditampilkan bila ada.
 * @param stale              true = percobaan lama; judul "Catatan percobaan lama" dan "Isian percobaan lama".
 * @returns JSX bukti, atau null bila tidak ada gambar maupun isian.
 *
 * State: busy (jenis gambar yang sedang dibuatkan tautannya, null bila tidak ada), error (pesan galat), viewer ({kind, url} gambar yang sedang
 * dibuka, null = dialog tertutup), imageFailed (gambar gagal dimuat browser). `alive` = ref penanda komponen masih terpasang.
 *
 * Langkah kerja: (1) hitung `shots` = jenis gambar yang ada rujukannya; (2) bila tidak ada gambar dan tidak ada isian -> return null;
 * (3) klik tombol gambar -> `open(kind)` -> minta signed URL -> bila sukses, simpan di `viewer` sehingga Dialog terbuka; (4) isian ditampilkan di <details>.
 * Kasus tepi: klik ganda diabaikan (`busy` sudah terisi); galat pembuatan tautan tampil sebagai pesan role="alert"; gambar yang gagal dimuat
 * menampilkan teks cadangan alih-alih ikon gambar rusak.
 * Efek samping: satu panggilan ke Supabase Storage (membuat tautan, bukan menulis). Tidak ada penulisan data.
 * Kalau diubah: menghapus penjaga `busy` mengizinkan banyak permintaan tautan sekaligus; menghapus `alive.current` membuat setState terpanggil
 * setelah komponen dicopot; memakai `screenshots.filled.url` langsung (tanpa signed URL) akan memakai tautan worker yang kedaluwarsa 7 hari.
 */
/**
 * Bukti dari agen: tangkapan layar formulir yang diisi (dan halaman setelah kirim bila ada), daftar isian yang
 * diisi, dan waktu percobaan. Tangkapan layar ada di bucket privat, jadi tautannya dibuat dengan sesi pengguna
 * saat tombol ditekan (berlaku satu jam) dan gambar dibuka di jendela di halaman ini. Hanya membaca.
 */
export default function AgentEvidence({ screenshots, filledFields, loggedAt, confirmationPhrase, stale = false }: Props) {
  // `??` (nullish coalescing): bila filledFields undefined/null, pakai array kosong sehingga `.length` dan `.map` aman.
  const fields = filledFields ?? [];
  // `(["filled", "after"] as const)` = array literal dibekukan (`as const`) sehingga tipenya tuple ["filled","after"], bukan string[]; `.filter` menyaring hanya jenis yang punya
  // rujukan di `screenshots`. `!!x` = ubah ke boolean (true bila ada). `screenshots?.[k]` = optional chaining dengan indeks: aman bila screenshots null. Urutan tombol selalu: filled lalu after.
  const shots: ShotKind[] = (["filled", "after"] as const).filter((k) => !!screenshots?.[k]);
  // Teks waktu percobaan; null bila `loggedAt` kosong atau tidak valid (maka baris waktu tidak digambar).
  const time = formatAttemptTime(loggedAt);
  // Tiap `useState<T>(awal)` mengembalikan [nilai, setter]; `<T>` = tipe nilai (generics). busy: jenis gambar yang sedang diproses atau null.
  const [busy, setBusy] = useState<ShotKind | null>(null);
  const [error, setError] = useState(""); // pesan galat saat membuka tangkapan layar
  // Gambar yang sedang dibuka di dialog: objek {kind, url} atau null. Dialog terbuka bila bukan null.
  const [viewer, setViewer] = useState<{ kind: ShotKind; url: string } | null>(null);
  const [imageFailed, setImageFailed] = useState(false); // true bila gambar gagal dimuat di browser
  // useRef(true) = kotak {current: true} yang bertahan antar render. Diubah ke false oleh pembersih efek di bawah saat komponen dicopot (unmount).
  const alive = useRef(true);
  // Dependensi `[]` = jalan sekali saat komponen terpasang: tandai hidup; fungsi yang di-return jalan saat komponen dicopot dan menandai tidak hidup lagi.
  useEffect(() => {
    alive.current = true; // tandai komponen masih terpasang
    return () => { // cleanup: dijalankan saat komponen dilepas
      alive.current = false; // tandai sudah dilepas supaya hasil async tidak mengubah state
    };
  }, []); // dependency [] = pasang sekali saja

  // Tanpa bukti sama sekali: tidak menggambar apa-apa. Posisinya sesudah semua hook (aturan hook), sehingga jumlah hook tiap render tetap sama.
  if (shots.length === 0 && fields.length === 0) return null;

  /**
   * Membuka tangkapan layar jenis tertentu di dialog.
   *
   * @param kind jenis gambar yang diklik ("filled" atau "after").
   * Langkah: (1) ambil rujukan gambar; abaikan bila tidak ada atau sedang ada proses lain (`busy`); (2) setBusy(kind) dan kosongkan galat;
   * (3) await signAgentScreenshot(ref) = minta tautan sementara ke Storage (hanya membuat tautan, tidak menulis); (4) bila komponen sudah dicopot, buang hasilnya;
   * (5) bila hasilnya mengandung "error" -> simpan pesan; (6) selain itu reset imageFailed dan simpan {kind, url} di `viewer` sehingga dialog terbuka.
   * `"error" in res` = pengecekan `in` yang juga menyempitkan tipe (type narrowing): hasil bertipe {url,fallback} | {error}, sesudah cek berarti kita tahu bentuknya.
   */
  // KONSEP: tangkapan layar disimpan di bucket privat; browser tidak bisa membukanya langsung. Fungsi ini meminta URL bertanda tangan sementara (signAgentScreenshot, src/services/agentScreenshotService.ts) lalu menampilkannya di dialog. Flag alive mencegah setState bila komponen sudah dilepas saat permintaan masih berjalan. Kalau diubah: tanpa pengecekan alive muncul peringatan React atau galat saat komponen sudah hilang.
  const open = async (kind: ShotKind) => {
    const ref = screenshots?.[kind]; // rujukan tangkapan layar jenis ini (filled atau after)
    if (!ref || busy) return; // tidak ada rujukan atau sedang membuka yang lain: berhenti
    setBusy(kind); // tandai tombol ini sibuk
    setError(""); // hapus galat lama
    const res = await signAgentScreenshot(ref); // minta URL bertanda tangan; await menunggu storage
    if (!alive.current) return; // komponen sudah dilepas: abaikan hasil
    setBusy(null); // lepas penanda sibuk
    if ("error" in res) { // hasil berupa galat
      setError(res.error); // tampilkan pesan galat
      return; // berhenti
    }
    setImageFailed(false); // reset penanda gambar gagal
    setViewer({ kind, url: res.url }); // buka dialog dengan URL sementara
  };

  // Peta JSX, di dalam <div data-testid="agent-evidence">:
  // 1. Judul kecil: "Bukti dari agen" atau (bila stale) "Catatan percobaan lama".
  // 2. Baris waktu percobaan dan baris tulisan halaman konfirmasi (hanya bila ada).
  // 3. Tombol gambar: `shots.map(...)` menggambar satu tombol per jenis; ikon berputar (Loader2) pada tombol yang sedang `busy`, semua tombol dinonaktifkan selama busy.
  // 4. Kotak galat (role="alert") bila `error` terisi.
  // 5. <details> lipat berisi daftar isian: label dan nilai tiap isian (`whitespace-pre-line` mempertahankan baris baru di nilai). `group-open:rotate-180` memutar panah
  //    saat <details> terbuka (kelas `group` pada <details> membuat varian ini bekerja).
  // 6. <Dialog open={!!viewer} ...>: gambar (atau pesan gagal muat bila imageFailed) + tautan "Buka di tab baru" (target _blank + rel noopener noreferrer supaya tab baru
  //    tidak bisa mengakses window.opener). Menutup dialog (Esc/klik luar) memanggil setViewer(null).
  // `&quot;` pada teks = entitas HTML untuk tanda petik ganda; alasan pastinya tidak tercatat di kode, kemungkinan untuk menuruti aturan lint yang melarang tanda petik mentah di teks JSX.
  return (
    // Wadah bukti; data-testid untuk tes otomatis.
    <div className="mt-3 space-y-2.5" data-testid="agent-evidence">
      {/* Judul bagian bukti; berbeda untuk percobaan lama (stale). */}
      <p className="text-xs font-semibold">{stale ? "Catatan percobaan lama" : "Bukti dari agen"}</p>
      {/* Waktu percobaan agen, hanya bila ada. */}
      {time && <p className="text-xs text-muted-foreground">Percobaan agen: {time}</p>}
      {/* Tulisan di halaman konfirmasi portal, hanya bila ada. */}
      {confirmationPhrase && (
        // Frasa konfirmasi yang terbaca di halaman setelah kirim (dikutip).
        <p className="text-xs text-muted-foreground">Tulisan di halaman konfirmasi: &quot;{confirmationPhrase}&quot;</p>
      )}

      {/* Tampilkan tombol hanya bila ada tangkapan layar. */}
      {shots.length > 0 && (
        // Baris tombol; flex-wrap agar turun ke bawah bila sempit.
        <div className="flex flex-wrap gap-2">
          {/* Satu tombol per tangkapan layar yang tersedia. */}
          {shots.map((kind) => (
            // Satu tombol per jenis tangkapan layar.
            <button
              // key unik untuk React.
              key={kind}
              // Jenis button agar tidak mengirim form.
              type="button"
              // Klik memanggil open(kind) untuk meminta URL bertanda tangan.
              onClick={() => open(kind)}
              // Semua tombol mati selama ada tangkapan layar yang sedang dibuka.
              disabled={busy !== null}
              // Kelas tampilan tombol.
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border-2 border-[#16150F]/15 bg-white px-3 text-xs font-semibold hover:border-[#0A5BE0] hover:text-[#0A5BE0] transition disabled:opacity-60"
            >
              {/* Ikon spinner saat membuka, selain itu ikon gambar. */}
              {busy === kind ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ImageIcon className="h-4 w-4" aria-hidden="true" />}
              {/* Teks tombol sesuai jenis tangkapan layar. */}
              {SHOT_BUTTON[kind]}
            </button>
          ))}
        </div>
      )}
      {/* Pesan galat membuka tangkapan layar, hanya bila ada. */}
      {error && (
        // Kotak galat (role alert agar dibacakan pembaca layar).
        <p role="alert" className="rounded-lg border-2 border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {/* Isi galat. */}
          {error}
        </p>
      )}

      {/* Daftar isian yang diisi agen, bisa dilipat (details), hanya bila ada. */}
      {fields.length > 0 && (
        // details = bagian lipat bawaan HTML untuk daftar isian.
        <details className="group rounded-lg border-2 border-[#16150F]/10 bg-white">
          {/* Judul lipatan (summary) dengan jumlah isian. */}
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-xs font-semibold">
            {/* Teks judul sesuai percobaan baru atau lama. */}
            {stale ? "Isian percobaan lama" : "Isian yang diisi agen"} ({fields.length})
            {/* Panah yang berputar saat terbuka. */}
            <ChevronDown className="h-4 w-4 transition group-open:rotate-180" aria-hidden="true" />
          </summary>
          {/* Daftar isian. */}
          <ul className="divide-y divide-[#16150F]/10 border-t-2 border-[#16150F]/10">
            {/* Satu butir per isian; key memakai indeks. */}
            {fields.map((f, i) => (
              // Satu isian: key memakai indeks (daftar tidak berubah urutan).
              <li key={i} className="px-3 py-2 text-xs">
                {/* Nama kolom formulir. */}
                <span className="block break-words font-medium">{f.label}</span>
                {/* STATUS BL-026: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/agentEvidence.test.ts) | E2E BELUM */}
                <span className="block whitespace-pre-line break-words text-muted-foreground">{fieldValueText(f)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {/* Dialog penampil gambar; terbuka bila viewer terisi. */}
      <Dialog open={!!viewer} onOpenChange={(o) => { if (!o) setViewer(null); }}>
        {/* Isi dialog. */}
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          {/* Isi hanya bila ada gambar yang dipilih. */}
          {viewer && (
            // Fragment kosong sebagai pembungkus dua elemen.
            <>
              {/* Kepala dialog. */}
              <DialogHeader>
                {/* Judul sesuai jenis tangkapan layar. */}
                <DialogTitle>{SHOT_TITLE[viewer.kind]}</DialogTitle>
                {/* Penjelasan: tautan berlaku satu jam. */}
                <DialogDescription>
                  {/* Waktu percobaan dan keterangan masa berlaku. */}
                  {time ? `Percobaan agen: ${time}. ` : ""}Tautan gambar berlaku satu jam; buka lagi bila perlu.
                </DialogDescription>
              </DialogHeader>
              {/* Bila gambar gagal dimuat tampil pesan; selain itu gambar tangkapan layar (img dengan alamat URL sementara; onError menandai gagal dimuat). */}
              {imageFailed ? (
                // Gambar gagal dimuat: tampilkan pesan galat.
                <p role="alert" className="rounded-lg border-2 border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {/* Isi pesan gagal. */}
                  {SCREENSHOT_LOAD_FAILED_TEXT}
                </p>
              // Kalau tidak gagal: tampilkan gambar.
              ) : (
                // Elemen gambar tangkapan layar.
                <img
                  // Sumber: URL sementara dari penyimpanan.
                  src={viewer.url}
                  // Teks alternatif sesuai jenis.
                  alt={SHOT_ALT[viewer.kind]}
                  // Bila gagal dimuat, tandai imageFailed.
                  onError={() => setImageFailed(true)}
                  // Kelas tampilan gambar.
                  className="w-full rounded-lg border-2 border-[#16150F]/10 object-contain"
                />
              )}
              {/* Tautan buka gambar di tab baru. */}
              <a
                // Tautan membuka gambar di tab baru.
                href={viewer.url}
                // Buka di tab baru.
                // Keamanan tautan keluar.
                target="_blank"
                rel="noopener noreferrer"
                // Kelas tampilan tautan.
                className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#0A5BE0] underline underline-offset-4"
              >
                {/* Ikon dan teks tautan. */}
                <ExternalLink className="h-4 w-4" aria-hidden="true" /> Buka di tab baru
              </a>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/*
 * WaitinglistPopup.tsx - jendela sapaan di beranda (landing page) yang mengajak pengunjung membuat akun.
 *
 * PERAN
 * Menampilkan dialog "Pendaftaran Applify sudah dibuka" sekitar 1,8 detik setelah beranda dibuka. Tombol "Daftar Gratis"
 * membawa ke halaman login mode daftar; tombol "Nanti saja", tombol tutup, klik latar, atau tombol Esc menutupnya.
 * Komponen mengatur fokus keyboard sendiri dan mengunci gulir halaman selama dialog terbuka.
 *
 * ANALOGI LARAVEL
 * Seperti modal Bootstrap/Alpine pada layout landing yang muncul lewat JavaScript setelah jeda, dan ingatannya disimpan di
 * browser (localStorage, mirip cookie) bukan di database. Tidak ada request ke server.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipanggil oleh: src/routes/index.tsx (`<WaitinglistPopup />`, di akhir halaman beranda).
 * - Membaca penanda localStorage "applify:waitinglist-joined" yang ditulis halaman src/routes/waitinglist.tsx saat pengguna sudah daftar minat.
 * - Memanggil: router (`navigate`) ke /login dengan parameter mode=daftar. Tidak memanggil backend atau Supabase.
 * - Berbeda dari dialog lain di aplikasi (yang memakai Radix), ini modal buatan sendiri; tes aksesibilitas mengecualikannya
 *   sebagai bagian landing page desain asli.
 *
 * DAFTAR ISI FILE
 * - DISMISSED_KEY, JOINED_KEY, SHOW_DELAY_MS : konstanta kunci localStorage dan jeda tampil.
 * - WaitinglistPopupProps : bentuk props.
 * - WaitinglistPopup      : komponen utama.
 *   - dismiss, onSignUp   : dua handler tombol.
 *
 * KONSEP REACT YANG MUNCUL DI FILE INI
 * - useState : state `open` (dialog terlihat atau tidak); mengubahnya memicu render ulang.
 * - useRef   : kotak {current} yang bertahan antar render tanpa memicu render ulang; di sini menunjuk elemen dialog dan elemen yang tadinya fokus.
 * - useEffect: kode sesudah tampil; fungsi yang di-return = pembersih saat dependensi berubah atau komponen dicopot.
 * - Render bersyarat: `if (!open) return null` berarti tidak ada yang digambar selama dialog tertutup.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa memakai localStorage, bukan database?"
 *    Jawab: pengunjung beranda belum login, jadi tidak ada akun untuk menyimpan preferensi. localStorage tersimpan per browser.
 * 2. "Apa fungsi `previousFocusRef`?"
 *    Jawab: aksesibilitas. Saat dialog menutup, fokus keyboard dikembalikan ke elemen yang tadinya fokus, supaya pengguna keyboard tidak "terlempar" ke awal halaman.
 * 3. "Apa bedanya `perSession` true dan false?"
 *    Jawab: saat menutup, nilai yang disimpan adalah cap waktu (bila true) atau "1" (bila false). Pemeriksaan di efek pertama hanya
 *    berhenti bila nilainya tepat "1", jadi dengan nilai bawaan true dialog muncul lagi tiap beranda dibuka; dengan false hanya sekali.
 * 4. "Apakah fokus terkunci di dalam dialog?"
 *    Jawab: tidak sepenuhnya. Kode memindahkan fokus ke dialog dan memulihkannya, tetapi tidak menangkap tombol Tab, sehingga fokus bisa keluar dari dialog.
 */

// Hook React. useEffect = efek sesudah tampil + pembersihan; useRef = penyimpan nilai/elemen yang tidak memicu render ulang; useState = state lokal.
import { useEffect, useRef, useState } from "react";
// useNavigate (TanStack Router) = hook yang memberi fungsi pindah halaman lewat kode (padanan `redirect()` di Laravel).
import { useNavigate } from "@tanstack/react-router";
// lucide-react = pustaka ikon SVG; tiap nama adalah komponen React kecil (Sparkles, X = tombol tutup, UserPlus, ShieldCheck).
import { Sparkles, X, UserPlus, ShieldCheck } from "lucide-react";

// Kunci localStorage (penyimpan teks di browser, per situs) untuk tanda "popup sudah ditutup". Nilai "1" = jangan tampilkan lagi; lihat dismiss untuk nilai lainnya.
const DISMISSED_KEY = "applify:waitinglist-dismissed";
// Kunci localStorage untuk tanda "sudah mendaftar minat". Ditulis oleh src/routes/waitinglist.tsx (nilai "1"); di sini hanya dibaca.
const JOINED_KEY = "applify:waitinglist-joined";
// Jeda bawaan sebelum dialog muncul: 1800 ms = 1,8 detik. Kalau diubah: angka lebih kecil membuat dialog langsung menutupi beranda; lebih besar menundanya.
const SHOW_DELAY_MS = 1800;

/**
 * Bentuk props popup. Keduanya opsional (`?`).
 * - delayMs    : jeda (ms) sebelum tampil; bawaan SHOW_DELAY_MS.
 * - perSession : true (bawaan) = dialog muncul lagi tiap beranda dibuka sampai pengguna daftar; false = hanya sekali sesudah ditutup.
 */
interface WaitinglistPopupProps {
  /** Optional delay override (ms) before popup appears. Default 1800. */
  delayMs?: number;
  /** If true, popup appears every page load (until joined). If false, only once per dismissed. */
  perSession?: boolean;
}

/**
 * Dialog ajakan daftar (komponen utama).
 *
 * @param delayMs    jeda tampil (bawaan 1800 ms).
 * @param perSession lihat WaitinglistPopupProps.
 * @returns JSX dialog, atau null saat tertutup.
 *
 * Langkah kerja:
 * 1. Efek pertama: bila bukan di browser, atau penanda "joined"/"dismissed" bernilai "1", jangan lakukan apa pun. Selain itu jadwalkan setTimeout yang membuka dialog setelah delayMs.
 * 2. Efek kedua (jalan saat `open` berubah): saat terbuka, simpan elemen yang sedang fokus, pindahkan fokus ke dialog, pasang pendengar Esc, kunci gulir body. Pembersih membalik semuanya dan mengembalikan fokus.
 * 3. `dismiss` menutup dan menulis penanda ke localStorage; `onSignUp` menutup dan berpindah ke /login?mode=daftar.
 *
 * Kasus tepi: localStorage bisa melempar galat (mode privat, diblokir); semua aksesnya dibungkus try/catch kosong sehingga dialog tetap bekerja tanpa mengingat apa pun.
 * Efek samping: timer, listener keyboard di window, mengubah style.overflow pada body, tulis localStorage, navigasi.
 * Kalau diubah: menghapus pembersih efek kedua membuat body tetap terkunci (tidak bisa digulir) setelah dialog menutup; mengganti `=== "1"` menjadi pemeriksaan keberadaan saja mengubah perilaku perSession.
 */
export function WaitinglistPopup({ delayMs = SHOW_DELAY_MS, perSession = true }: WaitinglistPopupProps) {
  // Fungsi pindah halaman; dipakai di onSignUp.
  const navigate = useNavigate();
  const [open, setOpen] = useState(false); // true = dialog tampil; false = tidak ada yang digambar (komponen mengembalikan null)
  // useRef<HTMLDivElement>(null): `<HTMLDivElement>` = generics TypeScript, menyatakan ref ini akan menunjuk sebuah elemen <div>. Dipasang ke dialog lewat atribut `ref` agar bisa difokuskan lewat kode.
  const dialogRef = useRef<HTMLDivElement>(null);
  // Menyimpan elemen yang fokus sebelum dialog terbuka agar fokus bisa dikembalikan saat ditutup.
  const previousFocusRef = useRef<HTMLElement | null>(null);

  // Efek jadwal tampil. `typeof window === "undefined"` melindungi bila kode jalan di server (SSR) yang tidak punya window. try/catch kosong `catch {}` menelan galat localStorage.
  // Pemeriksaan sengaja `=== "1"` persis; cap waktu dari dismiss (mode perSession) tidak sama dengan "1". Dependensi [delayMs]: dijadwalkan ulang bila jeda berubah.
  useEffect(() => {
    if (typeof window === "undefined") return; // aman untuk render di server atau lingkungan tanpa window: keluar tanpa menjadwalkan apa pun
    try { // try/catch karena localStorage bisa melempar galat (mode privat atau diblokir)
      if (window.localStorage.getItem(JOINED_KEY) === "1") return; // pengguna sudah mendaftar: jangan tampilkan lagi
      if (window.localStorage.getItem(DISMISSED_KEY) === "1") return; // pengguna sudah menutup sebelumnya: jangan tampilkan lagi
    } catch {} // galat localStorage diabaikan: dialog tetap tampil, hanya tidak mengingat pilihan
    const t = window.setTimeout(() => setOpen(true), delayMs); // tampilkan dialog setelah jeda delayMs (bawaan 1800 ms) supaya tidak mengagetkan saat halaman baru terbuka
    return () => window.clearTimeout(t); // cleanup: batalkan timer bila komponen dilepas sebelum jeda habis
  // Dependensi: efek dijalankan ulang bila delayMs berubah.
  }, [delayMs]);

  // Efek manajemen fokus dan keyboard, aktif hanya saat dialog terbuka (dependensi [open]).
  // `document.activeElement instanceof HTMLElement ? ... : null` = cek tipe sebelum menyimpan (bisa saja bukan elemen HTML).
  // `dialogRef.current?.focus()` = fokus ke dialog (butuh tabIndex={-1} pada elemennya). `onKey` menutup dialog bila tombol Escape.
  // Fungsi yang di-return (cleanup) melepas pendengar, membuka kunci gulir, dan mengembalikan fokus; `focus?.()` = panggil hanya bila fungsinya ada.
  useEffect(() => {
    if (!open) return; // saat tertutup tidak ada yang dipasang
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; // simpan elemen yang sedang fokus supaya fokus bisa dikembalikan saat dialog ditutup
    dialogRef.current?.focus(); // pindahkan fokus ke dialog (tabIndex -1 membuatnya bisa difokuskan lewat kode), penting bagi pengguna keyboard dan pembaca layar
    const onKey = (e: KeyboardEvent) => { // pendengar tombol keyboard
      if (e.key === "Escape") dismiss(); // tombol Esc menutup dialog
    };
    window.addEventListener("keydown", onKey); // pasang pendengar di window supaya Esc bekerja di mana pun fokusnya
    document.body.style.overflow = "hidden"; // kunci gulir halaman di belakang dialog
    return () => { // cleanup: dijalankan saat dialog menutup atau komponen dilepas
      window.removeEventListener("keydown", onKey); // lepas pendengar supaya tidak menumpuk
      document.body.style.overflow = ""; // kembalikan gulir halaman
      previousFocusRef.current?.focus?.(); // kembalikan fokus ke elemen sebelumnya (?. dua kali: elemen mungkin sudah tidak ada atau tanpa metode focus)
      previousFocusRef.current = null; // lepas rujukan
    };
  // Dependensi: efek dijalankan ulang bila status open berubah.
  }, [open]);

  // Menutup dialog dan mengingat pilihan. Nilai yang disimpan: cap waktu (String(Date.now())) bila perSession true, atau "1" bila false. Hanya "1" yang menghentikan tampil di kunjungan berikutnya.
  const dismiss = () => {
    setOpen(false); // tutup dialog
    try { // try/catch karena localStorage bisa melempar galat
      window.localStorage.setItem(DISMISSED_KEY, perSession ? String(Date.now()) : "1"); // catat bahwa pengguna menutup: perSession benar menyimpan waktu (penanda per sesi), salah menyimpan "1" (tidak muncul lagi)
    } catch {} // galat penyimpanan diabaikan; dialog tetap tertutup
  };

  // Menutup dialog lalu pindah ke halaman login dengan `?mode=daftar` (search param), sehingga form login langsung berada pada mode pendaftaran.
  const onSignUp = () => {
    setOpen(false); // tutup dialog
    navigate({ to: "/login", search: { mode: "daftar" } }); // pindah ke halaman login dalam mode daftar (/login?mode=daftar); search memberi parameter query tanpa menulis URL manual
  };

  // Selama tertutup tidak ada yang digambar. Posisinya sesudah semua hook (aturan hook React: urutan pemanggilan hook tidak boleh berubah antar render).
  if (!open) return null;

  // Peta JSX: pembungkus layar penuh (posisi fixed, z-index tinggi, animasi `animate-popIn`) berisi dua lapis:
  // 1. Lapisan latar gelap + blur (aria-hidden); mengkliknya memanggil dismiss.
  // 2. Dialog: role="dialog", aria-modal="true", aria-labelledby menunjuk judul (id waitinglist-popup-title), tabIndex={-1} agar bisa difokuskan lewat kode. Isinya
  //    garis gradien aksen, tombol tutup (ikon X), lencana "Pendaftaran", judul, paragraf, daftar tiga manfaat (array literal langsung di-`.map`, key = teks), dan dua tombol
  //    (Daftar Gratis -> onSignUp, Nanti saja -> dismiss), plus catatan kecil.
  // Catatan: tombol-tombol di file ini tidak memakai type="button"; aman karena tidak ada <form> pembungkus.
  return (
    // Pembungkus layar penuh popup; z-index tinggi agar di atas konten.
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center px-4 py-6 animate-popIn">
      {/* Latar gelap di belakang dialog; klik pada latar menutup dialog (seperti klik di luar jendela). aria-hidden menyembunyikannya dari pembaca layar. */}
      <div
        // Lapisan gelap di belakang dialog.
        className="absolute inset-0 bg-[#16150F]/60 backdrop-blur-sm"
        // Klik di luar dialog menutupnya.
        onClick={dismiss}
        // Dekorasi: disembunyikan dari pembaca layar.
        aria-hidden="true"
      />

      {/* Kotak dialog: role dialog dan aria-modal memberi tahu pembaca layar bahwa ini jendela modal; aria-labelledby menunjuk judul; ref dipakai untuk fokus. */}
      <div
        // ref ke elemen dialog untuk memindahkan fokus.
        ref={dialogRef}
        // Peran dialog untuk pembaca layar.
        role="dialog"
        // aria-modal: konten di belakang dianggap tidak aktif.
        aria-modal="true"
        // Judul dialog menunjuk id judul di bawah.
        aria-labelledby="waitinglist-popup-title"
        // tabIndex -1: bisa difokuskan lewat kode saja.
        tabIndex={-1}
        // Kelas tampilan dialog.
        className="relative w-full max-w-md glass rounded-3xl overflow-hidden shadow-2xl animate-popUp outline-none"
      >
        {/* Accent gradient strip */}
        <div className="absolute inset-x-0 top-0 h-1 gradient-primary" aria-hidden="true" />

        {/* Close button */}
        <button
          // Klik menutup dialog (dismiss).
          onClick={dismiss}
          // Label tombol bagi pembaca layar.
          aria-label="Tutup"
          // Kelas tampilan tombol tutup.
          className="absolute top-3 right-3 h-8 w-8 rounded-lg grid place-items-center text-muted-foreground hover:bg-black/[5%] hover:text-foreground transition z-10"
        >
          {/* Ikon silang. */}
          <X className="h-4 w-4" />
        </button>

        {/* Isi dialog dengan padding. */}
        <div className="p-6 md:p-7">
          {/* Badge */}
          <div className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full bg-[#D2F801] text-[#16150F] text-[10px] font-bold uppercase tracking-wider">
            {/* Ikon dan teks lencana kecil di atas judul. */}
            <Sparkles className="h-3 w-3" /> Pendaftaran
          </div>

          {/* Heading */}
          <h2
            // ID judul, dipakai aria-labelledby.
            id="waitinglist-popup-title"
            // Kelas tampilan judul.
            className="mt-3 font-display text-2xl md:text-3xl font-extrabold tracking-tight leading-tight"
          >
            {/* Judul dialog (id sama dengan aria-labelledby di atas). */}
            Pendaftaran Applify sudah dibuka.
          </h2>
          {/* Paragraf penjelasan. */}
          <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
            {/* Teks: akun gratis bisa dibuat lewat tombol; formulir minat bersifat opsional. */}
            Kamu bisa membuat akun gratis lewat tombol di bawah. Formulir minat bersifat opsional.
          </p>

          {/* Benefits */}
          <ul className="mt-4 space-y-2 text-sm">
            {/* Daftar tiga manfaat dari array teks; map membuat satu li per teks. */}
            {[
              "Lengkapi profil dan CV", // manfaat 1
              "Cari lowongan dan siapkan draf lamaran", // manfaat 2
              "Tinjau dan setujui sebelum dikirim", // manfaat 3 (menegaskan persetujuan pengguna sebelum kirim)
            // Telusuri tiga manfaat (map seperti foreach di Blade) lalu gambar tiap butir.
            ].map((b) => (
              // Satu butir manfaat; key unik untuk React.
              <li key={b} className="flex items-start gap-2">
                {/* Lingkaran hijau kecil sebagai penanda daftar. */}
                <div className="mt-0.5 h-4 w-4 rounded-full bg-[#1C9656]/15 grid place-items-center shrink-0">
                  {/* Ikon perisai centang. */}
                  <ShieldCheck className="h-2.5 w-2.5 text-[#1C9656]" />
                </div>
                {/* Teks manfaat. */}
                <span>{b}</span>
              </li>
            ))}
          </ul>

          {/* CTAs */}
          <div className="mt-5 flex flex-col sm:flex-row gap-2">
            {/* Tombol utama Daftar Gratis: menutup dialog lalu ke halaman daftar (onSignUp). */}
            <button
              // Klik tombol daftar memanggil onSignUp.
              onClick={onSignUp}
              // Kelas tampilan tombol utama.
              className="flex-1 h-11 rounded-xl gradient-primary text-white font-semibold text-sm hover:opacity-90 transition inline-flex items-center justify-center gap-1.5"
            >
              {/* Ikon tambah pengguna dan label tombol. */}
              <UserPlus className="h-4 w-4" />
              {/* Teks tombol. */}
              Daftar Gratis
            </button>
            {/* Tombol sekunder Nanti saja: menutup dialog dan mencatat penutupan (dismiss). */}
            <button
              // Klik tombol Nanti saja memanggil dismiss.
              onClick={dismiss}
              // Kelas tampilan tombol sekunder.
              className="h-11 px-4 rounded-xl border-2 border-[color:var(--border)] bg-white text-sm font-semibold hover:bg-black/[3%] transition"
            >
              {/* Label tombol. */}
              Nanti saja
            </button>
          </div>

          {/* Keterangan kecil di bawah tombol. */}
          <p className="mt-3 text-[11px] text-muted-foreground text-center">
            {/* Teks keterangan. */}
            Kamu juga bisa menutup pesan ini dan tetap memakai beranda.
          </p>
        </div>
      </div>
    </div>
  );
}

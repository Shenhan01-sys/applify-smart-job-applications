/*
 * =====================================================================================================
 * ExtensionKeeper.tsx : pembaruan senyap sambungan ekstensi (tidak menampilkan apa pun)
 * =====================================================================================================
 *
 * PERAN FILE
 * Token akses ekstensi Chrome/Edge berumur 8 jam. Komponen tak terlihat ini memeriksa jadwal pembaruan selama pengguna membuka
 * Applify: sekali 2,5 detik sesudah halaman dibuka, tiap 5 menit, dan saat tab kembali terlihat. Bila token tinggal 60 menit atau sudah
 * habis, token baru dibuat dan dititipkan ke ekstensi lewat jembatan pesan. Tujuannya agar tugas antrean tidak berhenti tiap 8 jam.
 * Aturan "perlu diperbarui atau tidak" ada di src/lib/extensionLink.ts; di sini hanya jadwalnya.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: src/components/app/AppShell.tsx (`<ExtensionKeeper />`), sehingga aktif di semua halaman yang masuk akun.
 *   - Memanggil: useAuth (id pengguna), automationApi.createExtensionToken (src/services/automationApi.ts, ke backend Fastify),
 *     browserLinkDeps dan renewExtensionIfNeeded (src/lib/extensionLink.ts), EXTENSION_TOKEN_TTL_SECONDS (src/lib/extensionConnect.ts).
 *   - Tes: tests/extensionLink.test.ts (juga memeriksa bahwa kode file ini tidak mencatat atau menyimpan token).
 *
 * ANALOGI LARAVEL
 * Mirip scheduler `$schedule->call(...)->everyFiveMinutes()` yang memperbarui token, tetapi berjalan di browser pengguna selama tab
 * terbuka (bukan di server). Komponen yang mengembalikan null = "service provider" kecil tanpa tampilan.
 *
 * KONSEP REACT DI FILE INI
 *   - Komponen = fungsi yang mengembalikan JSX; di sini selalu null (tanpa tampilan).
 *   - useEffect = kode yang jalan sesudah tampil dan setiap kali dependensinya berubah; fungsi yang di-return = pembersih.
 *
 * DAFTAR ISI
 *   - CHECK_EVERY_MS, FIRST_CHECK_DELAY_MS : jeda pengecekan berkala dan pengecekan pertama.
 *   - ExtensionKeeper : komponen (export bernama).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa galat diabaikan?
 *   J: Percobaan berikutnya hanya 5 menit lagi, dan kartu persetujuan tetap menyediakan tombol Hubungkan ulang ekstensi sebagai jalur manual.
 *   T: Untuk apa pembersih di akhir efek?
 *   J: Menghentikan timer dan pendengar event saat komponen dilepas atau userId berganti, supaya tidak ada pekerjaan berjalan untuk akun lama.
 *   T: Apakah token disimpan di komponen ini?
 *   J: Tidak. Token hanya lewat dalam fungsi pembaruan dan dititipkan ke ekstensi; tes memeriksa bahwa kode ini tidak menyimpannya.
 */

// useEffect = hook React untuk menjalankan kode sesudah komponen tampil dan membersihkannya saat dilepas.
import { useEffect } from "react";
// useAuth = hook penyedia data login (src/contexts/AuthContext.tsx); dipakai untuk id pengguna.
import { useAuth } from "@/contexts/AuthContext";
// Klien HTTP ke backend Fastify; dipakai meminta token ekstensi baru.
import { automationApi } from "@/services/automationApi";
// Umur token yang diminta (detik): 8 jam.
import { EXTENSION_TOKEN_TTL_SECONDS } from "@/lib/extensionConnect";
// browserLinkDeps = merakit dependensi pembaruan (kirim pesan ke ekstensi, catat metadata); renewExtensionIfNeeded = memutuskan dan memperbarui bila perlu.
import { browserLinkDeps, renewExtensionIfNeeded } from "@/lib/extensionLink";

// CHECK_EVERY_MS = 5 menit dalam milidetik (5 x 60 x 1000). FIRST_CHECK_DELAY_MS = 2,5 detik: pengecekan pertama menunggu halaman tenang.
const CHECK_EVERY_MS = 5 * 60 * 1000;
const FIRST_CHECK_DELAY_MS = 2500; // jeda sebelum pengecekan pertama: 2,5 detik agar tidak berebut dengan pemuatan halaman

// Props: tidak ada. Nilai kembali: selalu null (tanpa tampilan). Efek samping: memanggil backend untuk membuat token dan mengirim pesan ke ekstensi
// ketika perlu. Kalau diubah: menghapus `[userId]` dari dependensi membuat efek tidak dibuat ulang saat akun berganti.
// STATUS UAT-048: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/extensionLink.test.ts) | E2E BELUM
/**
 * Pembaruan senyap sambungan ekstensi. Tidak menampilkan apa pun. Selama pengguna yang sudah pernah menyambungkan
 * ekstensi membuka Applify, token yang tinggal <= 60 menit (atau sudah habis) diganti baru dan dititipkan ke ekstensi
 * lewat jembatan, jadi tugas antrean tidak berhenti tiap 8 jam. Aturannya ada di `lib/extensionLink.ts`; di sini hanya
 * jadwalnya: sekali sesudah halaman dibuka, tiap 5 menit, dan saat tab kembali terlihat. Token tidak disimpan di komponen.
 */
export function ExtensionKeeper() {
  // user bisa null (belum login). `user?.id ?? ""` = ambil id bila ada (`?.`), kalau tidak pakai teks kosong (`??`).
  const { user } = useAuth();
  const userId = user?.id ?? ""; // id pengguna, atau teks kosong bila belum login; dipakai sebagai dependensi efek
  // Efek jalan saat pertama tampil dan tiap userId berubah. Bila tidak ada pengguna atau mode demo aktif, tidak melakukan apa-apa.
  useEffect(() => {
    if (!userId || import.meta.env.VITE_MOCK_MODE === "true") return; // tanpa pengguna atau di mode contoh, tidak ada yang dijadwalkan; cara lain: pasang komponen ini hanya bila user ada, hasilnya sama
    // run = satu pengecekan pembaruan. `mint` = fungsi pembuat token (dipanggil renewExtensionIfNeeded hanya bila token perlu diganti).
    const run = () => {
      const mint = () => automationApi.createExtensionToken(EXTENSION_TOKEN_TTL_SECONDS); // pembuat token dibungkus fungsi; dipanggil renewExtensionIfNeeded hanya bila token benar-benar perlu diganti (tersisa 60 menit atau kurang)
      // Galat apa pun (jaringan, sesi habis) diabaikan: percobaan berikutnya 5 menit lagi, dan kartu persetujuan tetap
      // menyediakan tombol Hubungkan ulang ekstensi.
      void renewExtensionIfNeeded(browserLinkDeps(userId, mint)).catch(() => undefined);
    };
    // Tiga pemicu pengecekan: (1) sekali setelah 2,5 detik; (2) berulang tiap 5 menit; (3) saat tab kembali terlihat
    // (document.visibilityState === "visible"), karena timer di tab latar bisa tertunda oleh browser.
    const first = window.setTimeout(run, FIRST_CHECK_DELAY_MS);
    const timer = window.setInterval(run, CHECK_EVERY_MS); // pengecekan berulang tiap 5 menit selama aplikasi terbuka
    const onVisible = () => { // pengecekan saat tab kembali terlihat
      if (document.visibilityState === "visible") run(); // timer di tab latar bisa tertunda browser, jadi cek ulang begitu tab terlihat
    };
    document.addEventListener("visibilitychange", onVisible); // pasang pendengar visibilitychange di dokumen
    // Pembersih efek: batalkan timeout, interval, dan pendengar visibilitychange agar tidak bocor atau jalan untuk akun lama.
    return () => {
      window.clearTimeout(first); // batalkan timeout pertama
      window.clearInterval(timer); // batalkan timer berulang
      document.removeEventListener("visibilitychange", onVisible); // lepas pendengar supaya tidak jalan untuk akun lama
    };
  }, [userId]); // dependensi userId: efek dibuat ulang bila pengguna berganti akun
  // Komponen tak terlihat: tidak ada elemen yang digambar.
  return null;
}

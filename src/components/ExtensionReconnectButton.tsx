/*
 * =====================================================================================================
 * ExtensionReconnectButton.tsx : tombol "Hubungkan ulang ekstensi" di kartu persetujuan
 * =====================================================================================================
 *
 * PERAN FILE
 * Ekstensi Chrome/Edge Applify memegang token akses yang berumur terbatas. Bila token habis atau ekstensi tidak lagi terhubung,
 * kartu di /approvals menampilkan tombol ini. Satu klik: minta token baru ke backend, lalu titipkan ke ekstensi lewat jembatan
 * pesan browser, tanpa pindah halaman dan tanpa salin tempel. Bila ekstensi tidak menjawab (belum terpasang atau versi lama),
 * pengguna diarahkan ke Pengaturan, tempat jalur salin tempel manual masih ada.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: src/components/AgentApplyStatus.tsx (di kartu status lamaran, lewat prop onReconnected untuk memuat ulang status).
 *   - Memanggil: useAuth (src/contexts/AuthContext.tsx) untuk id pengguna; automationApi.createExtensionToken (src/services/automationApi.ts,
 *     ke backend Fastify); connectExtension dan browserLinkDeps (src/lib/extensionLink.ts); EXTENSION_TOKEN_TTL_SECONDS
 *     (src/lib/extensionConnect.ts, umur token 8 jam).
 *   - Tes: tests/extensionLink.test.ts.
 *
 * ANALOGI LARAVEL
 * Mirip tombol Livewire/Blade yang memanggil endpoint "regenerate API token" (seperti Sanctum createToken) lalu menyimpan
 * token itu ke aplikasi klien. Bedanya, penyimpanannya ke ekstensi browser lewat window.postMessage, bukan ke database.
 *
 * KONSEP REACT DI FILE INI
 *   - Komponen = fungsi yang mengembalikan JSX (seperti Blade component); props = argumen dari induk (di sini `onReconnected`).
 *   - useState = variabel yang kalau diubah lewat setter membuat komponen dirender ulang otomatis (di sini `state` untuk
 *     idle/working/failed/mint_failed).
 *
 * DAFTAR ISI
 *   - ReconnectState           : tipe empat keadaan tombol.
 *   - ExtensionReconnectButton : komponen (export bernama), berisi handler `reconnect`.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Apa beda "failed" dan "mint_failed"?
 *   J: mint_failed = backend gagal membuat token (pesan galat sendiri). failed = token berhasil dibuat tetapi ekstensi tidak
 *      menjawab atau menolak; yang ditampilkan tautan ke Pengaturan > ekstensi untuk jalur manual.
 *   T: Kenapa tombol dimatikan saat state "working"?
 *   J: Mencegah klik ganda. Selain itu connectExtension di lib/extensionLink.ts sendiri satu-proses-sekaligus (single flight).
 *   T: Apa yang terjadi bila `onReconnected?.()` dihapus?
 *   J: Token tetap sampai ke ekstensi, tetapi kartu tidak memuat ulang statusnya, sehingga peringatan "perlu hubungkan ulang" bisa
 *      tetap tampil sampai pengguna memuat ulang halaman.
 */

// useState = hook React untuk menyimpan state komponen (dibahas di header).
import { useState } from "react";
// Link dari TanStack Router = tautan antar halaman tanpa muat ulang penuh (hash="ekstensi" melompat ke bagian ekstensi di Pengaturan).
import { Link } from "@tanstack/react-router";
// lucide-react = pustaka ikon SVG berbentuk komponen React: Loader2 (spinner), RefreshCw (muat ulang).
import { Loader2, RefreshCw } from "lucide-react";
// useAuth = hook penyedia data login (src/contexts/AuthContext.tsx); di sini hanya dipakai untuk `user.id`.
import { useAuth } from "@/contexts/AuthContext";
// automationApi = klien HTTP ke backend Fastify (src/services/automationApi.ts); dipakai untuk meminta token ekstensi baru.
import { automationApi } from "@/services/automationApi";
// Umur token ekstensi yang diminta (detik): 8 jam.
import { EXTENSION_TOKEN_TTL_SECONDS } from "@/lib/extensionConnect";
// Teks tombol/pesan (satu sumber teks), browserLinkDeps (merakit dependensi: pengiriman pesan ke ekstensi dan pencatatan metadata
// di browser), dan connectExtension (minta token lalu titipkan ke ekstensi) dari src/lib/extensionLink.ts.
import {
  EXTENSION_OPEN_SETTINGS_LABEL,
  EXTENSION_RECONNECTING_LABEL,
  EXTENSION_RECONNECT_FAILED_TEXT,
  EXTENSION_RECONNECT_LABEL,
  EXTENSION_RECONNECT_MINT_FAILED_TEXT,
  browserLinkDeps,
  connectExtension,
} from "@/lib/extensionLink";

// Empat keadaan tombol (union type = salah satu nilai literal ini): idle = menunggu klik; working = sedang proses;
// failed = ekstensi tidak menjawab/menolak (tampilkan jalur manual); mint_failed = backend gagal membuat token.
type ReconnectState = "idle" | "working" | "failed" | "mint_failed";

// Komponen: props `onReconnected` opsional (dipanggil setelah ekstensi menjawab ack). Nilai kembali: JSX tombol plus pesan
// sesuai `state`. Tipe inline `{ onReconnected?: () => void }`: tanda `?` = boleh tidak diisi; `() => void` = fungsi tanpa argumen.
// Kalau diubah: urutan `setState("working")` lebih dulu membuat tombol langsung mati dan berputar sebelum jaringan dipanggil.
// STATUS UAT-048: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/extensionLink.test.ts) | E2E BELUM
/**
 * Tombol "Hubungkan ulang ekstensi" di kartu persetujuan: membuat token baru dan menitipkannya ke ekstensi di tempat,
 * tanpa pindah halaman dan tanpa salin tempel. Dulu tombol ini hanya membuka Pengaturan. Hanya bila ekstensi tidak
 * menjawab (belum terpasang atau versi lama), pengguna diarahkan ke Pengaturan, tempat jalur salin tempel masih ada.
 * `onReconnected` dipanggil sesudah ekstensi menjawab ack, supaya kartu memuat ulang statusnya.
 */
export function ExtensionReconnectButton({ onReconnected }: { onReconnected?: () => void }) {
  // Ambil pengguna yang sedang login dari Context (lihat AuthContext.tsx). `user` bisa null bila belum selesai memuat.
  const { user } = useAuth();
  // state = keadaan tombol; setState mengubahnya dan memicu render ulang. Generic `<ReconnectState>` membatasi nilainya pada empat teks di atas.
  const [state, setState] = useState<ReconnectState>("idle");

  // Handler klik, async karena menunggu jaringan (await).
  //  1. state -> "working" (tombol mati, ikon berputar).
  //  2. `mint` = fungsi pembuat token (belum dipanggil di sini; connectExtension yang memanggilnya) lewat backend.
  //  3. connectExtension(...) = minta token lalu titipkan ke ekstensi; hasilnya objek dengan `status`.
  //     `user?.id ?? ""`: `?.` aman bila user null, `??` memakai teks kosong sebagai cadangan.
  //  4. status "connected": kembali "idle", panggil onReconnected?.() (tanda `?.` = panggil hanya bila fungsi diberikan), selesai.
  //  5. selain itu: "mint_failed" bila backend gagal, kalau tidak "failed" (ekstensi tidak menjawab atau menolak).
  const reconnect = async () => {
    setState("working");
    const mint = () => automationApi.createExtensionToken(EXTENSION_TOKEN_TTL_SECONDS);
    const outcome = await connectExtension(browserLinkDeps(user?.id ?? "", mint));
    if (outcome.status === "connected") {
      setState("idle");
      onReconnected?.();
      return;
    }
    setState(outcome.status === "mint_failed" ? "mint_failed" : "failed");
  };

  // Struktur JSX di bawah (komentar tidak boleh di dalam JSX): <div> > <button onClick={reconnect} disabled saat working> yang
  // berisi spinner atau ikon muat ulang dan label sesuai state > bila state "failed": <div role="alert"> berisi pesan dan
  // <Link to="/settings" hash="ekstensi"> > bila "mint_failed": <p role="alert"> berisi pesan galat pembuatan token.
  // `{state === "x" && (...)}` = render bersyarat (seperti @if). Ekspresi `a ? b : c` memilih ikon/label.
  return (
    <div className="mt-2 space-y-2">
      <button
        type="button"
        onClick={reconnect}
        disabled={state === "working"}
        data-testid="extension-reconnect-button"
        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border-2 border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 disabled:opacity-60"
      >
        {state === "working" ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
        {state === "working" ? EXTENSION_RECONNECTING_LABEL : EXTENSION_RECONNECT_LABEL}
      </button>
      {state === "failed" && (
        <div role="alert" data-testid="extension-reconnect-failed" className="space-y-1.5">
          <p>{EXTENSION_RECONNECT_FAILED_TEXT}</p>
          <Link
            to="/settings"
            hash="ekstensi"
            data-testid="extension-reconnect-link"
            className="inline-flex min-h-9 items-center gap-1 rounded-lg border-2 border-amber-300 bg-white px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-100"
          >
            {EXTENSION_OPEN_SETTINGS_LABEL}
          </Link>
        </div>
      )}
      {state === "mint_failed" && (
        <p role="alert" data-testid="extension-reconnect-mint-failed">
          {EXTENSION_RECONNECT_MINT_FAILED_TEXT}
        </p>
      )}
    </div>
  );
}

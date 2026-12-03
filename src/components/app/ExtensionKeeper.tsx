import { useEffect } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { automationApi } from "@/services/automationApi";
import { EXTENSION_TOKEN_TTL_SECONDS } from "@/lib/extensionConnect";
import { browserLinkDeps, renewExtensionIfNeeded } from "@/lib/extensionLink";

const CHECK_EVERY_MS = 5 * 60 * 1000;
const FIRST_CHECK_DELAY_MS = 2500;

// STATUS UAT-048: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/extensionLink.test.ts) | E2E BELUM
/**
 * Pembaruan senyap sambungan ekstensi. Tidak menampilkan apa pun. Selama pengguna yang sudah pernah menyambungkan
 * ekstensi membuka Applify, token yang tinggal <= 60 menit (atau sudah habis) diganti baru dan dititipkan ke ekstensi
 * lewat jembatan, jadi tugas antrean tidak berhenti tiap 8 jam. Aturannya ada di `lib/extensionLink.ts`; di sini hanya
 * jadwalnya: sekali sesudah halaman dibuka, tiap 5 menit, dan saat tab kembali terlihat. Token tidak disimpan di komponen.
 */
export function ExtensionKeeper() {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  useEffect(() => {
    if (!userId || import.meta.env.VITE_MOCK_MODE === "true") return;
    const run = () => {
      const mint = () => automationApi.createExtensionToken(EXTENSION_TOKEN_TTL_SECONDS);
      // Galat apa pun (jaringan, sesi habis) diabaikan: percobaan berikutnya 5 menit lagi, dan kartu persetujuan tetap
      // menyediakan tombol Hubungkan ulang ekstensi.
      void renewExtensionIfNeeded(browserLinkDeps(userId, mint)).catch(() => undefined);
    };
    const first = window.setTimeout(run, FIRST_CHECK_DELAY_MS);
    const timer = window.setInterval(run, CHECK_EVERY_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") run();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId]);
  return null;
}

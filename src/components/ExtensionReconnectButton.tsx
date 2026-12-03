import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Loader2, RefreshCw } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { automationApi } from "@/services/automationApi";
import { EXTENSION_TOKEN_TTL_SECONDS } from "@/lib/extensionConnect";
import {
  EXTENSION_OPEN_SETTINGS_LABEL,
  EXTENSION_RECONNECTING_LABEL,
  EXTENSION_RECONNECT_FAILED_TEXT,
  EXTENSION_RECONNECT_LABEL,
  EXTENSION_RECONNECT_MINT_FAILED_TEXT,
  browserLinkDeps,
  connectExtension,
} from "@/lib/extensionLink";

type ReconnectState = "idle" | "working" | "failed" | "mint_failed";

// STATUS UAT-048: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/extensionLink.test.ts) | E2E BELUM
/**
 * Tombol "Hubungkan ulang ekstensi" di kartu persetujuan: membuat token baru dan menitipkannya ke ekstensi di tempat,
 * tanpa pindah halaman dan tanpa salin tempel. Dulu tombol ini hanya membuka Pengaturan. Hanya bila ekstensi tidak
 * menjawab (belum terpasang atau versi lama), pengguna diarahkan ke Pengaturan, tempat jalur salin tempel masih ada.
 * `onReconnected` dipanggil sesudah ekstensi menjawab ack, supaya kartu memuat ulang statusnya.
 */
export function ExtensionReconnectButton({ onReconnected }: { onReconnected?: () => void }) {
  const { user } = useAuth();
  const [state, setState] = useState<ReconnectState>("idle");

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

import type { Page } from "@playwright/test";

// UAT-048: tiruan skrip konten ekstensi (bridge.js). Menjawab ping dan menitipkan token seperti ekstensi sungguhan:
// hanya dari jendela dan origin yang sama, ack tanpa token. Token yang diterima dicatat di window.__bridgeTokens.
export async function installFakeExtension(app: Page, opts: { connected?: boolean; accept?: boolean } = {}) {
  await app.addInitScript((o) => {
    const w = window as unknown as { __bridgeTokens: string[]; __bridgeMessages: string[] };
    w.__bridgeTokens = [];
    w.__bridgeMessages = [];
    window.addEventListener("message", (e) => {
      if (e.source !== window || e.origin !== location.origin) return;
      const d = e.data as { type?: string; nonce?: string; token?: string } | null;
      if (!d || typeof d !== "object" || typeof d.type !== "string" || !d.type.startsWith("applify:ext-")) return;
      w.__bridgeMessages.push(d.type);
      if (d.type === "applify:ext-ping") {
        window.postMessage({ type: "applify:ext-hello", nonce: d.nonce, version: "0.1.36", connected: !!o.connected }, location.origin);
      } else if (d.type === "applify:ext-token" && typeof d.token === "string" && d.token.startsWith("ext_tok_v1.")) {
        w.__bridgeTokens.push(d.token);
        window.postMessage(
          o.accept === false ? { type: "applify:ext-ack", nonce: d.nonce, ok: false, error: "invalid_token" } : { type: "applify:ext-ack", nonce: d.nonce, ok: true, version: "0.1.36" },
          location.origin,
        );
      }
    });
  }, opts);
}

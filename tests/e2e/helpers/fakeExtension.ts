// Helper e2e Playwright: meniru skrip konten ekstensi Chrome Applify (bridge) di halaman, supaya tes bisa menguji sambungan ekstensi tanpa memasang ekstensi sungguhan.
// Konsep: window.postMessage adalah cara halaman web dan skrip ekstensi saling berkirim pesan; di sini tiruan menjawab ping dan menerima token seperti aslinya.
// Padanan Laravel: seperti Http::fake() atau mock untuk layanan luar, hanya saja dipasang di sisi browser.
// Token yang diterima dicatat di window.__bridgeTokens sehingga tes bisa memeriksa apa yang dikirim halaman.
// Catatan: hanya pesan dari jendela dan origin yang sama yang dijawab, sama dengan aturan keamanan di ekstensi asli.
import type { Page } from "@playwright/test";

// UAT-048: tiruan skrip konten ekstensi (bridge.js). Menjawab ping dan menitipkan token seperti ekstensi sungguhan:
// hanya dari jendela dan origin yang sama, ack tanpa token. Token yang diterima dicatat di window.__bridgeTokens.
export async function installFakeExtension(app: Page, opts: { connected?: boolean; accept?: boolean } = {}) { // opsi: connected (ekstensi sudah tersambung), accept (menerima token atau menolak)
  await app.addInitScript((o) => { // addInitScript: skrip dijalankan di halaman sebelum kode aplikasi
    const w = window as unknown as { __bridgeTokens: string[]; __bridgeMessages: string[] }; // tipe jendela: dua daftar catatan untuk tes
    w.__bridgeTokens = []; // daftar token yang diterima
    w.__bridgeMessages = []; // daftar tipe pesan yang terlihat
    window.addEventListener("message", (e) => { // pasang pendengar pesan
      if (e.source !== window || e.origin !== location.origin) return; // abaikan pesan dari jendela atau origin lain
      const d = e.data as { type?: string; nonce?: string; token?: string } | null; // bentuk pesan yang diharapkan
      if (!d || typeof d !== "object" || typeof d.type !== "string" || !d.type.startsWith("applify:ext-")) return; // abaikan pesan yang bukan milik protokol ekstensi
      w.__bridgeMessages.push(d.type); // catat tipe pesan
      if (d.type === "applify:ext-ping") { // ping dari halaman
        window.postMessage({ type: "applify:ext-hello", nonce: d.nonce, version: "0.1.36", connected: !!o.connected }, location.origin); // jawab hello berisi versi dan status tersambung
      } else if (d.type === "applify:ext-token" && typeof d.token === "string" && d.token.startsWith("ext_tok_v1.")) { // pesan token dengan awalan yang benar
        w.__bridgeTokens.push(d.token); // catat token
        window.postMessage( // balas ack
          o.accept === false ? { type: "applify:ext-ack", nonce: d.nonce, ok: false, error: "invalid_token" } : { type: "applify:ext-ack", nonce: d.nonce, ok: true, version: "0.1.36" }, // ack gagal bila accept false, sukses bila tidak
          location.origin,
        );
      }
    });
  }, opts); // opsi diteruskan ke skrip
}
